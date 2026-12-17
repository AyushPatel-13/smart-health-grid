import { withSystem } from "@/lib/db";

// Health check for the keep-awake ping: also touches the database so a hosted
// one is not paused for inactivity.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await withSystem((q) => q.query(`select 1`));
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
