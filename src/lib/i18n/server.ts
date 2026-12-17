import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { createTranslator, getDictionary, LOCALE_COOKIE, normalizeLocale, type Locale } from "./index";

export const getLocale = cache(async (): Promise<Locale> => {
  const store = await cookies();
  const chosen = store.get(LOCALE_COOKIE)?.value;
  if (chosen) return normalizeLocale(chosen);
  // No choice yet: follow the phone or browser language (Hindi first if it is preferred).
  const accept = (await headers()).get("accept-language") ?? "";
  const first = accept.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("hi") ? "hi" : "en";
});

export const getI18n = cache(async () => {
  const locale = await getLocale();
  const dict = getDictionary(locale);
  return { locale, dict, ...createTranslator(dict) };
});
