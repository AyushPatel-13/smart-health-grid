import "server-only";
import { headers } from "next/headers";

// Simple per-instance throttle for public endpoints.
const hits = new Map<string, number[]>();

function over(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (hits.size > 5000) hits.clear(); // bound memory on small hosts
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > limit;
}

/** True when this visitor's network has exceeded the limit. */
export async function throttle(bucket: string, limit: number, windowMs: number): Promise<boolean> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return over(`${bucket}:${ip}`, limit, windowMs);
}

/** True when attempts against one account exceed the limit, wherever they come from. */
export function throttleKey(bucket: string, key: string, limit: number, windowMs: number): boolean {
  return over(`${bucket}#${key}`, limit, windowMs);
}
