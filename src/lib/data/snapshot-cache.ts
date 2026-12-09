// Short-lived, per-user cache for the district analytics snapshot.
//
// Building the snapshot (stock simulation, forecasts, risk scores for every
// centre) is the most expensive part of rendering most pages. The result does
// not depend on the interface language, so a language switch, or returning to
// a page, can reuse it instead of recomputing it on the server.
//
// Freshness rules:
// - Entries are keyed by user (RLS scope) and IST day.
// - Any write path (server actions, patient registration, allocation runs)
//   calls `invalidateSnapshots()`, so changes show up on the next render.
// - Entries also expire after a short TTL as a safety net for writes made
//   outside the app (e.g. directly in the database).

const TTL_MS = 60_000;
const MAX_ENTRIES = 64;

interface Entry<T> {
  version: number;
  expires: number;
  value: Promise<T>;
}

interface CacheState {
  version: number;
  entries: Map<string, Entry<unknown>>;
}

// Kept on globalThis so dev-mode module reloads share one cache.
const g = globalThis as unknown as { __shgSnapshotCache?: CacheState };
const state: CacheState = (g.__shgSnapshotCache ??= { version: 0, entries: new Map() });

/** Drop every cached snapshot. Call after any data change. */
export function invalidateSnapshots(): void {
  state.version += 1;
  state.entries.clear();
}

/**
 * Return the cached value for `key`, or compute and cache it. A failed
 * computation is never cached. `now` is injectable for tests.
 */
export function cachedSnapshot<T>(key: string, compute: () => Promise<T>, now: number = Date.now()): Promise<T> {
  const hit = state.entries.get(key) as Entry<T> | undefined;
  if (hit && hit.version === state.version && hit.expires > now) return hit.value;

  const version = state.version;
  const value = compute();
  state.entries.set(key, { version, expires: now + TTL_MS, value });
  value.catch(() => {
    if (state.entries.get(key)?.value === value) state.entries.delete(key);
  });

  // Bound memory: evict the oldest entries first (Map keeps insertion order).
  while (state.entries.size > MAX_ENTRIES) {
    const oldest = state.entries.keys().next().value;
    if (oldest === undefined) break;
    state.entries.delete(oldest);
  }
  return value;
}

export const SNAPSHOT_CACHE_TTL_MS = TTL_MS;
