export default function AdminLoading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="h-3 w-32 animate-pulse rounded bg-slate-200/80" />
        <div className="h-6 w-56 animate-pulse rounded bg-slate-200/80" />
        <div className="h-3 w-72 animate-pulse rounded bg-slate-100" />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-slate-200/80 bg-white px-4 py-3">
            <div className="h-2.5 w-20 animate-pulse rounded bg-slate-100" />
            <div className="mt-3 h-6 w-12 animate-pulse rounded bg-slate-200/70" />
            <div className="mt-2 h-2.5 w-24 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4 lg:col-span-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="size-8 shrink-0 animate-pulse rounded-lg bg-slate-100" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200/70" />
                <div className="h-2.5 w-1/3 animate-pulse rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4">
          <div className="h-3 w-24 animate-pulse rounded bg-slate-200/70" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-9 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      </div>

      <p className="text-center text-[11px] text-slate-400">Loading your workspace…</p>
    </div>
  );
}
