"use client";

import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import type { MapCentre } from "@/app/(public)/centres/map-data/route";
import { localName } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/components/ui/primitives";

// Symbols: PHC = blue circle with a white cross; CHC = larger red square with
// a white "H"; fictional demo centres = grey diamond.
const PHC_SVG = `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#1d4ed8" stroke="#fff" stroke-width="2"/><path d="M8.5 5h3v3.5H15v3h-3.5V15h-3v-3.5H5v-3h3.5z" fill="#fff"/></svg>`;
const CHC_SVG = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#dc2626" stroke="#fff" stroke-width="2"/><path d="M7.5 6h2.6v4.7h3.8V6h2.6v12h-2.6v-4.9h-3.8V18H7.5z" fill="#fff"/></svg>`;
const DEMO_SVG = `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M10 1l9 9-9 9-9-9z" fill="#64748b" stroke="#fff" stroke-width="2"/></svg>`;

const MP_BOUNDS: [[number, number], [number, number]] = [[21.05, 74.0], [26.9, 82.85]];
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function CentresMap({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { t, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const [data, setData] = useState<MapCentre[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [show, setShow] = useState({ PHC: true, CHC: true });
  const [district, setDistrict] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/centres/map-data")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: MapCentre[]) => live && setData(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !box.current || map.current) return;
      const m = L.map(box.current, { zoomControl: true, scrollWheelZoom: !compact, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);
      // Smaller symbols when zoomed out, so 1,600 centres do not hide each other.
      const size = () => box.current?.setAttribute("data-zoom", m.getZoom() <= 7 ? "far" : m.getZoom() <= 9 ? "mid" : "near");
      m.on("zoomend", size);
      m.fitBounds(MP_BOUNDS);
      size();
      map.current = m;
      layer.current = L.layerGroup().addTo(m);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, [compact]);

  const districts = useMemo(() => [...new Set((data ?? []).filter((c) => c[8]).map((c) => c[4]))].sort(), [data]);
  const visible = useMemo(
    () => (data ?? []).filter((c) => show[c[3]] && (!district || c[4] === district)),
    [data, show, district],
  );

  // Zoomed out, centres are dots on one canvas, which stays smooth with
  // 1,600 of them on a phone. Zoomed in, the ones in view get their symbols.
  const fitted = useRef("");
  useEffect(() => {
    if (!ready || !layer.current || !map.current) return;
    let cancelled = false;
    let detach: (() => void) | undefined;
    (async () => {
      const L = (await import("leaflet")).default;
      const m = map.current;
      if (cancelled || !layer.current || !m) return;
      const canvas = L.canvas({ padding: 0.5 });
      const icons = {
        PHC: L.divIcon({ html: PHC_SVG, className: "shg-pin", iconSize: [18, 18], iconAnchor: [9, 9], popupAnchor: [0, -8] }),
        CHC: L.divIcon({ html: CHC_SVG, className: "shg-pin", iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -11] }),
        DEMO: L.divIcon({ html: DEMO_SVG, className: "shg-pin", iconSize: [18, 18], iconAnchor: [9, 9], popupAnchor: [0, -8] }),
      };
      const popup = (c: MapCentre) => () => {
        const name = localName({ name: c[1], name_hi: c[2] }, locale);
        const place = [c[5], c[4]].filter(Boolean).join(", ");
        const kind = t(c[3] === "CHC" ? "site.centres.chc" : "site.centres.phc");
        return (
          `<strong>${esc(name)}</strong><br/><span>${esc(kind)}${c[8] ? "" : ` · ${esc(t("site.map.demo"))}`}</span><br/><span>${esc(place)}</span>` +
          `<div style="margin-top:6px;display:flex;gap:12px"><a href="/book?centre=${c[0]}">${esc(t("site.centres.book"))}</a>` +
          `<a href="https://www.google.com/maps/dir/?api=1&destination=${c[6]},${c[7]}" target="_blank" rel="noopener noreferrer">${esc(t("site.map.directions"))}</a></div>`
        );
      };
      let mode = "";
      const draw = () => {
        const g = layer.current;
        if (!g) return;
        const near = m.getZoom() >= 9;
        if (!near && mode === "dots") return;
        g.clearLayers();
        mode = near ? "symbols" : "dots";
        if (!near) {
          for (const c of visible) {
            const chc = c[3] === "CHC";
            L.circleMarker([c[6], c[7]], {
              renderer: canvas, radius: chc ? 5 : 3.5, weight: 1, color: "#ffffff",
              fillColor: !c[8] ? "#64748b" : chc ? "#dc2626" : "#1d4ed8", fillOpacity: 0.95,
            }).bindPopup(popup(c)).addTo(g);
          }
          return;
        }
        const view = m.getBounds().pad(0.3);
        for (const c of visible) {
          if (!view.contains([c[6], c[7]])) continue;
          const name = localName({ name: c[1], name_hi: c[2] }, locale);
          const kind = t(c[3] === "CHC" ? "site.centres.chc" : "site.centres.phc");
          L.marker([c[6], c[7]], { icon: !c[8] ? icons.DEMO : icons[c[3]], title: name, alt: `${kind}: ${name}`, zIndexOffset: c[3] === "CHC" ? 500 : 0 })
            .bindPopup(popup(c))
            .addTo(g);
        }
      };
      draw();
      m.on("moveend", draw);
      detach = () => m.off("moveend", draw);
      const key = `${district}|${visible.length}`;
      if (district && visible.length && fitted.current !== key) {
        fitted.current = key;
        m.fitBounds(L.latLngBounds(visible.map((c) => [c[6], c[7]] as [number, number])).pad(0.15));
      }
    })();
    return () => {
      cancelled = true;
      detach?.();
    };
  }, [ready, visible, district, locale, t]);

  function nearMe() {
    navigator.geolocation?.getCurrentPosition(
      (p) => map.current?.setView([p.coords.latitude, p.coords.longitude], 11),
      () => undefined,
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  }

  const counts = { PHC: (data ?? []).filter((c) => c[8] && c[3] === "PHC").length, CHC: (data ?? []).filter((c) => c[8] && c[3] === "CHC").length };

  return (
    <div className={cn("overflow-hidden rounded-xl border border-line bg-white", className)}>
      {!compact && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-3 py-2 text-[13px]">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={show.PHC} onChange={(e) => setShow((s) => ({ ...s, PHC: e.target.checked }))} />
            <span dangerouslySetInnerHTML={{ __html: PHC_SVG }} className="inline-flex" />
            {t("site.map.phc", { n: counts.PHC })}
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={show.CHC} onChange={(e) => setShow((s) => ({ ...s, CHC: e.target.checked }))} />
            <span dangerouslySetInnerHTML={{ __html: CHC_SVG }} className="inline-flex" />
            {t("site.map.chc", { n: counts.CHC })}
          </label>
          <select
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            aria-label={t("site.book.district")}
            className="h-9 rounded-md border border-line bg-white px-2"
          >
            <option value="">{t("site.map.allDistricts")}</option>
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <button type="button" onClick={nearMe} className="h-9 rounded-md border border-line px-3 font-medium hover:border-brand-500">
            {t("site.map.nearMe")}
          </button>
        </div>
      )}
      <div className="relative">
        <div ref={box} className={cn("z-0 w-full", compact ? "h-64" : "h-[60vh] min-h-[360px]")} role="region" aria-label={t("site.map.label")} />
        {(failed || !data) && (
          <p className="absolute inset-x-0 top-2 mx-auto w-fit rounded bg-white/90 px-3 py-1 text-[13px] shadow">
            {failed ? t("site.map.failed") : t("site.map.loading")}
          </p>
        )}
      </div>
      {compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
          <span className="inline-flex items-center gap-3">
            <span className="inline-flex items-center gap-1"><span dangerouslySetInnerHTML={{ __html: PHC_SVG }} className="inline-flex" /> PHC</span>
            <span className="inline-flex items-center gap-1"><span dangerouslySetInnerHTML={{ __html: CHC_SVG }} className="inline-flex" /> CHC</span>
          </span>
          <Link href="/centres" className="font-medium text-brand-700 underline">
            {t("site.map.open")}
          </Link>
        </div>
      )}
    </div>
  );
}
