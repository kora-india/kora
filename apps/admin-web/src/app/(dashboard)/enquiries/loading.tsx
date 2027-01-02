function Sk({ className }: { className?: string }) {
  return (
    <div className={`animate-pulse rounded-md bg-muted ${className ?? ""}`} />
  );
}

export default function EnquiriesLoading() {
  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <div className="space-y-2">
        <Sk className="h-8 w-32" />
        <Sk className="h-4 w-72 max-w-full" />
      </div>
      <Sk className="h-9 w-64 rounded-lg" />
      <div className="divide-y rounded-xl border bg-card">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-3 p-4 sm:p-5">
            <Sk className="h-5 w-56" />
            <Sk className="h-4 w-40" />
            <Sk className="h-4 w-80 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
