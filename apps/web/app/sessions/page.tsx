import type { Metadata } from "next"
import { Suspense } from "react"

import { WeekView } from "@/components/sessions/week-view"
import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"

export const metadata: Metadata = { title: "Sundays — Early Eagles" }

// The club's weeks (P1-015.2): back through the Sundays already played, a
// week at a time, up to this week. Reached from the home card's "Past Sundays".
// WeekView reads ?week= with useSearchParams, so it renders on the device,
// under Suspense; the fallback holds the navigator's place.
export default function SessionsPage() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-12 md:px-8 md:py-16">
      <span className="label label-accent text-primary">Fixtures · Week by week</span>
      <h1 className="display mt-6 text-5xl text-foreground md:text-7xl">The Sundays</h1>
      <p className="mt-6 max-w-prose text-base leading-relaxed text-muted-foreground">
        Every week the club has played, newest first. Step back a week with the arrow; this week is as far as it goes.
      </p>
      <Suspense
        fallback={
          <Skeleton label="Loading the week" className="mt-10">
            <SkeletonBlock className="h-[7.5rem] w-full rounded-lg md:h-[8.5rem]" />
          </Skeleton>
        }
      >
        <WeekView />
      </Suspense>
    </main>
  )
}
