// Shown the moment a visitor clicks a link, while the page is fetched.
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite" className="animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="h-8 w-2/3 max-w-md rounded-lg bg-slate-200" />
      <div className="mt-3 h-4 w-full max-w-xl rounded bg-slate-200/80" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <div className="h-40 rounded-2xl border border-line bg-white" />
        <div className="h-40 rounded-2xl border border-line bg-white" />
      </div>
      <div className="mt-4 h-56 rounded-2xl border border-line bg-white" />
    </div>
  );
}
