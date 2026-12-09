"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Dictionary } from "./en";
import { createTranslator, LOCALE_COOKIE, type Locale, type TFunction, type TxFunction } from "./index";

interface I18nValue {
  locale: Locale;
  t: TFunction;
  tx: TxFunction;
  /** Switch language instantly on the client; the cookie is written locally. */
  switchLocale: (next: Locale) => Promise<void>;
}

const I18nContext = createContext<I18nValue | null>(null);

// The other dictionary is loaded lazily (and prefetched when the browser is idle)
// so a language switch never has to wait for the network.
const loaders: Record<Locale, () => Promise<Dictionary>> = {
  en: () => import("./en").then((m) => m.default),
  hi: () => import("./hi").then((m) => m.default),
};

export function I18nProvider({ locale, dict, children }: { locale: Locale; dict: Dictionary; children: ReactNode }) {
  // `pending` is the locale the user just chose, shown immediately while the
  // server-rendered parts of the page catch up in the background.
  const [pending, setPending] = useState<{ locale: Locale; dict: Dictionary; from: Locale } | null>(null);
  const localeRef = useRef(locale);
  const cache = useRef<Partial<Record<Locale, Dictionary>>>({ [locale]: dict });

  useEffect(() => {
    cache.current[locale] = dict;
    localeRef.current = locale;
  }, [locale, dict]);

  useEffect(() => {
    const other: Locale = locale === "en" ? "hi" : "en";
    const warm = () => {
      loaders[other]().then((d) => {
        cache.current[other] = d;
      });
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm);
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 800);
    return () => window.clearTimeout(id);
  }, [locale]);

  // The override only applies while the server still renders the locale it was set from.
  const active = pending && pending.from === locale && pending.locale !== locale ? pending : { locale, dict };

  const switchLocale = useCallback(async (next: Locale) => {
    const d = cache.current[next] ?? (await loaders[next]());
    cache.current[next] = d;
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    document.documentElement.lang = next;
    setPending({ locale: next, dict: d, from: localeRef.current });
  }, []);

  const value = useMemo(
    () => ({ locale: active.locale, ...createTranslator(active.dict), switchLocale }),
    [active.locale, active.dict, switchLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}
