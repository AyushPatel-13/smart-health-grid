import { describe, expect, it, vi } from "vitest";
import { isDemoMode, isDemoResetEnabled, usesHostedDatabase, usesLocalAuth } from "@/lib/env";

describe("isDemoResetEnabled", () => {
  it("allows the in-app reset in demo mode by default", () => {
    vi.stubEnv("SHG_DATA_MODE", "demo");
    vi.stubEnv("SHG_DISABLE_DEMO_RESET", "");
    expect(isDemoResetEnabled()).toBe(true);
  });

  it("is turned off on small hosts with SHG_DISABLE_DEMO_RESET=1", () => {
    vi.stubEnv("SHG_DATA_MODE", "demo");
    vi.stubEnv("SHG_DISABLE_DEMO_RESET", "1");
    expect(isDemoResetEnabled()).toBe(false);
  });

  it("is never available on a permanent database, where it would erase real sign-ups", () => {
    vi.stubEnv("SHG_DATA_MODE", "auto");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("DATABASE_URL", "postgres://test@localhost/test");
    vi.stubEnv("SHG_DISABLE_DEMO_RESET", "");
    expect(usesHostedDatabase()).toBe(true);
    expect(usesLocalAuth()).toBe(true);
    expect(isDemoMode()).toBe(false);
    expect(isDemoResetEnabled()).toBe(false);
    vi.stubEnv("SHG_DATA_MODE", "demo");
    expect(usesHostedDatabase()).toBe(false);
  });

  it("is never available outside demo mode", () => {
    vi.stubEnv("SHG_DATA_MODE", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("DATABASE_URL", "postgres://test@localhost/test");
    vi.stubEnv("SHG_DISABLE_DEMO_RESET", "");
    expect(isDemoResetEnabled()).toBe(false);
  });
});
