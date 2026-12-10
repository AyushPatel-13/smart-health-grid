/** Only these same-site paths may be used as a post-sign-in destination. */
export function safeNext(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return v && /^\/(?:book|patient)(?:[/?][\w\-./?=&%:]*)?$/.test(v) ? v : "/patient";
}
