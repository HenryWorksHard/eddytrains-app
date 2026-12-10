/**
 * Skeleton loader for the workout detail page.
 *
 * Mirrors the header (back button, exercise count, progress segments,
 * workout name), the focus exercise, the compact rows under it and the
 * complete-workout button at the bottom. Transparent so the page backdrop
 * shows through.
 */
export default function WorkoutLoading() {
  return (
    <div className="min-h-screen pb-nav">
      {/* Header */}
      <div className="px-5 pt-4">
        <div className="flex items-center justify-between">
          <div className="w-[38px] h-[38px] rounded-full bg-white/10 animate-pulse" />
          <div className="h-4 w-28 bg-white/10 animate-pulse rounded-full" />
          <div className="w-[38px]" />
        </div>
        <div className="flex gap-[5px] mt-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex-1 h-[5px] rounded-full bg-white/10" />
          ))}
        </div>
        <div className="mt-5 space-y-2">
          <div className="h-3.5 w-32 bg-white/10 animate-pulse rounded-full" />
          <div className="h-5 w-52 bg-white/10 animate-pulse rounded-full" />
        </div>
      </div>

      <main className="px-4 pt-5 space-y-2.5">
        {/* Focus exercise */}
        <div className="px-1 pt-3 pb-2 space-y-3">
          <div className="h-7 w-64 bg-white/10 animate-pulse rounded-full" />
          <div className="h-4 w-48 bg-white/10 animate-pulse rounded-full" />
          <div className="flex gap-2 pt-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[34px] w-20 bg-white/10 animate-pulse rounded-full" />
            ))}
          </div>
        </div>
        <div className="h-64 bg-white/[0.075] animate-pulse rounded-3xl" />

        {/* Upcoming rows */}
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 bg-white/[0.075] animate-pulse rounded-3xl" />
        ))}

        {/* Inline complete button */}
        <div className="h-14 bg-white/[0.075] animate-pulse rounded-full !mt-6" />
      </main>
    </div>
  )
}
