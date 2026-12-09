import { beforeEach, describe, expect, it, vi } from "vitest";
import { cachedSnapshot, invalidateSnapshots, SNAPSHOT_CACHE_TTL_MS } from "@/lib/data/snapshot-cache";

describe("snapshot cache", () => {
  beforeEach(() => invalidateSnapshots());

  it("reuses the result for the same key instead of recomputing", async () => {
    const compute = vi.fn(async () => ({ facilities: 13 }));
    const a = await cachedSnapshot("user-1|2026-12-10", compute, 1_000);
    const b = await cachedSnapshot("user-1|2026-12-10", compute, 2_000);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(b).toBe(a);
  });

  it("keeps users (RLS scopes) and days separate", async () => {
    const compute = vi.fn(async () => Math.random());
    await cachedSnapshot("admin|2026-12-10", compute, 0);
    await cachedSnapshot("staff|2026-12-10", compute, 0);
    await cachedSnapshot("admin|2026-12-11", compute, 0);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it("recomputes after any data change is signalled", async () => {
    let n = 0;
    const compute = async () => ++n;
    expect(await cachedSnapshot("k", compute, 0)).toBe(1);
    invalidateSnapshots();
    expect(await cachedSnapshot("k", compute, 0)).toBe(2);
  });

  it("expires entries after the TTL", async () => {
    let n = 0;
    const compute = async () => ++n;
    expect(await cachedSnapshot("k", compute, 0)).toBe(1);
    expect(await cachedSnapshot("k", compute, SNAPSHOT_CACHE_TTL_MS - 1)).toBe(1);
    expect(await cachedSnapshot("k", compute, SNAPSHOT_CACHE_TTL_MS + 1)).toBe(2);
  });

  it("never caches a failed computation", async () => {
    const failing = vi.fn(async () => {
      throw new Error("db down");
    });
    await expect(cachedSnapshot("k", failing, 0)).rejects.toThrow("db down");
    const ok = vi.fn(async () => "fresh");
    expect(await cachedSnapshot("k", ok, 1)).toBe("fresh");
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("does not resurrect a computation that was running when data changed", async () => {
    let release!: (v: string) => void;
    const slow = () => new Promise<string>((r) => (release = r));
    const pending = cachedSnapshot("k", slow, 0);
    invalidateSnapshots();
    release("stale");
    await pending;
    const fresh = vi.fn(async () => "fresh");
    expect(await cachedSnapshot("k", fresh, 1)).toBe("fresh");
  });
});
