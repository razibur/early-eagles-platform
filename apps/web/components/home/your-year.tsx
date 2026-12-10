"use client"

import { useQuery } from "@tanstack/react-query"
import Link from "next/link"

import { useApiFetch } from "@/components/providers/api-provider"
import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api/client"
import { fetchStandings, formatPlayed, STANDINGS_KEY, yearOf } from "@/lib/roster/standings"

// Your year at the club on the member home (P1-032.2, ADR-0004): your place,
// Sundays played and times paid, from your row in GET /leaderboard?period=year.
// Same query as /roster, so either page fills the other's cache.

type Me = { userId: string }

export function YourYear() {
  const apiFetch = useApiFetch()
  const board = useQuery({ queryKey: STANDINGS_KEY, queryFn: () => fetchStandings(apiFetch), retry: false })
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiFetch<Me>("/me"), retry: false })

  const error = board.error ?? me.error
  const year = board.data && me.data ? yearOf(board.data, me.data.userId) : null

  return (
    <section aria-labelledby="your-year-label" className="rounded-lg bg-card p-5 ring-1 ring-rule md:p-8">
      <h2 id="your-year-label" className="label label-accent text-primary">
        Your year
      </h2>

      {error ? (
        <p className="mt-5 text-muted-foreground">{problemText(error)}</p>
      ) : board.isPending || me.isPending ? (
        <Skeleton label="Loading your year" className="mt-5">
          <SkeletonBlock className="h-24 w-full" />
        </Skeleton>
      ) : year === null ? (
        <p className="mt-5 text-muted-foreground">You&apos;re not on this year&apos;s standings yet.</p>
      ) : (
        <>
          <dl className="mt-5 grid grid-cols-3 divide-x divide-rule rounded-md ring-1 ring-rule">
            <Figure label="Place" value={year.row.rank} note={`of ${year.of}${year.tied ? " · tied" : ""}`} />
            <Figure label="Played" value={year.row.sessionsAttended} />
            <Figure label="Paid" value={year.row.timesPaid} />
          </dl>
          <p className="mt-4 text-sm text-muted-foreground">
            {year.row.lastPlayed ? `Last played ${formatPlayed(year.row.lastPlayed)}.` : "Not played yet this year."} Played counts every Sunday you said
            yes to that went ahead.
          </p>
        </>
      )}

      <Link
        href="/roster"
        className="label mt-6 inline-flex min-h-11 items-center gap-2 text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Full standings →
      </Link>
    </section>
  )
}

function Figure({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-2 py-4">
      {/* dt first, as a <dl> group needs; the figure is lifted above it visually. */}
      <dt className="label text-muted-foreground">{label}</dt>
      <dd className="display figures order-first text-5xl text-foreground">{value}</dd>
      {note && <dd className="figures text-xs text-muted-foreground">{note}</dd>}
    </div>
  )
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in to see your year."
    if (error.status === 403) return "You're not on this club's roster yet. Your club's admin adds you."
    if (error.status === 400 || error.status === 404) return "The standings aren't open at this address yet."
  }
  return "Couldn't reach the club right now."
}
