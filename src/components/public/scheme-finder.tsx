"use client";

import { useState } from "react";
import { ExternalLink, Phone } from "lucide-react";

export type Need = "pregnant" | "child" | "senior" | "card" | "tb";

export interface SchemeView {
  key: string;
  name: string;
  what: string;
  who: string;
  bring: string;
  /** Empty: meant for everyone. */
  needs: Need[];
  link?: string;
  call?: string;
}

interface Labels {
  checkTitle: string;
  checkHint: string;
  questions: Record<Need, string>;
  mayApply: string;
  forEveryone: string;
  showing: string;
  clear: string;
  what: string;
  who: string;
  bring: string;
  official: string;
  call: string;
}

/** Tick what fits the family; matching schemes move to the top. Nothing leaves the browser. */
export function SchemeFinder({ schemes, labels }: { schemes: SchemeView[]; labels: Labels }) {
  const [ticked, setTicked] = useState<Set<Need>>(new Set());
  const matches = (s: SchemeView) => s.needs.some((n) => ticked.has(n));
  const shown = ticked.size
    ? [...schemes].sort((a, b) => Number(matches(b)) - Number(matches(a)) || Number(!b.needs.length) - Number(!a.needs.length))
    : schemes;
  const count = schemes.filter((s) => matches(s) || !s.needs.length).length;
  const toggle = (n: Need) =>
    setTicked((cur) => {
      const next = new Set(cur);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  return (
    <div className="space-y-6">
      <section aria-labelledby="finder" className="rounded-xl border border-teal-200 bg-teal-50 p-5">
        <h2 id="finder" className="text-[16px] font-semibold">{labels.checkTitle}</h2>
        <p className="mt-1 text-[13px] text-ink-muted">{labels.checkHint}</p>
        <fieldset className="mt-3 grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">{labels.checkTitle}</legend>
          {(Object.keys(labels.questions) as Need[]).map((n) => (
            <label key={n} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-white px-3 py-2.5 text-[14px] has-[:checked]:border-teal-600 has-[:checked]:bg-white">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-teal-600" checked={ticked.has(n)} onChange={() => toggle(n)} />
              {labels.questions[n]}
            </label>
          ))}
        </fieldset>
        {ticked.size > 0 && (
          <p role="status" className="mt-3 flex flex-wrap items-center gap-3 text-[14px] font-medium text-teal-900">
            {labels.showing.replace("{n}", String(count))}
            <button type="button" onClick={() => setTicked(new Set())} className="min-h-9 rounded-md px-2 text-brand-700 underline">
              {labels.clear}
            </button>
          </p>
        )}
      </section>

      <ul className="grid gap-4 md:grid-cols-2">
        {shown.map((s) => {
          const hit = matches(s);
          const faded = ticked.size > 0 && !hit && s.needs.length > 0;
          return (
            <li
              key={s.key}
              className={`flex flex-col rounded-xl border bg-white p-5 transition-opacity ${hit ? "border-teal-600 ring-1 ring-teal-600" : "border-line"} ${faded ? "opacity-60" : ""}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-[16px] font-semibold leading-snug">{s.name}</h3>
                {hit ? (
                  <span className="rounded-full bg-teal-600 px-2.5 py-0.5 text-[12px] font-semibold text-white">{labels.mayApply}</span>
                ) : (
                  !s.needs.length && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[12px] font-medium text-ink-muted">{labels.forEveryone}</span>
                )}
              </div>
              <dl className="mt-3 space-y-2 text-[14px]">
                {([["what", s.what], ["who", s.who], ["bring", s.bring]] as const).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[12px] font-semibold uppercase tracking-wide text-ink-muted">{labels[k]}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {(s.link || s.call) && (
                <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-3 text-[14px] font-medium">
                  {s.link && (
                    <a href={s.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-brand-700 underline">
                      {labels.official} <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  )}
                  {s.call && (
                    <a href={`tel:${s.call.replace(/\D/g, "")}`} className="inline-flex min-h-10 items-center gap-1.5 text-brand-700 underline">
                      <Phone className="size-3.5" aria-hidden /> {labels.call.replace("{no}", s.call)}
                    </a>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
