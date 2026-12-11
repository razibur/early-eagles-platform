"use client"

import { useQuery } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

import { useApiFetch } from "@/components/providers/api-provider"
import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api/client"
import { describeSession, detailsKey, isSessionList, startOf, type SessionDetails, type SessionSummary } from "@/lib/sessions/next-session"
import { answerLine, formatLongDate, shiftWeek, sundayOf, weekCaption, weekToShow } from "@/lib/sessions/week"
import { cn } from "@/lib/utils"

// The club's weeks, one at a time (P1-015.2), from GET /sessions?week=. The
// week lives in the URL (?week=2026-W47), so a week can be shared and the
// browser's back button walks back through the weeks visited. The navigator
// goes back through history and stops at this week; a future or malformed
// ?week= shows this week. Rendered on the device only (useSearchParams under
// Suspense), so "this week" is the member's own clock.

export const weekKey = (week: string) => ["sessions", "week", week] as const

export function WeekView() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const now = new Date()
  const week = weekToShow(params.get("week"), now)
  const atThisWeek = week === weekToShow(null, now)

  const go = (count: number) => {
    const target = shiftWeek(week, count)
    const query = target === weekToShow(null, now) ? "" : `?week=${target}`
    router.push(`${pathname}${query}`, { scroll: false })
  }

  return (
    <div className="mt-10">
      <Navigator week={week} now={now} atThisWeek={atThisWeek} onBack={() => go(-1)} onForward={() => go(1)} />
      <WeekSessions key={week} week={week} now={now} />
    </div>
  )
}

function Navigator({ week, now, atThisWeek, onBack, onForward }: { week: string; now: Date; atThisWeek: boolean; onBack: () => void; onForward: () => void }) {
  const sunday = sundayOf(week)!
  const number = week.slice(-2).replace(/^0/, "")
  return (
    <nav aria-label="Weeks" className="relative overflow-hidden rounded-lg bg-card ring-1 ring-rule">
      {/* The week number, jersey-sized, behind the date: the scoreboard's watermark */}
      <span aria-hidden className="display figures pointer-events-none absolute -bottom-6 right-16 text-[8rem] leading-none text-rule/60 select-none md:right-24 md:text-[11rem]">
        {number}
      </span>
      <div className="relative grid grid-cols-[auto_1fr_auto] items-center gap-2 p-2 md:gap-4 md:p-3">
        <Arrow label="Previous week" onClick={onBack}>
          <ChevronLeft aria-hidden className="size-6" />
        </Arrow>
        <div aria-live="polite" className="min-w-0 py-3 text-center">
          <p className="label label-accent text-primary">
            {weekCaption(week, now)} <span className="figures text-muted-foreground">· Week {number}</span>
          </p>
          <h2 className="display mt-2 text-2xl text-foreground md:text-4xl">
            <time dateTime={isoDate(sunday)}>{formatLongDate(sunday)}</time>
          </h2>
        </div>
        <Arrow label="Next week" onClick={onForward} disabled={atThisWeek}>
          <ChevronRight aria-hidden className="size-6" />
        </Arrow>
      </div>
    </nav>
  )
}

function Arrow({ label, onClick, disabled = false, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-12 place-items-center rounded-md text-foreground ring-1 ring-rule transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground/40 disabled:ring-rule/40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}

function WeekSessions({ week, now }: { week: string; now: Date }) {
  const apiFetch = useApiFetch()
  const sessions = useQuery({
    queryKey: weekKey(week),
    queryFn: async () => {
      const list = await apiFetch<unknown>(`/sessions?week=${week}`)
      if (!isSessionList(list)) throw new Error("Unexpected session list")
      return [...list].sort((a, b) => startOf(a).getTime() - startOf(b).getTime())
    },
    retry: false,
  })

  if (sessions.isPending) return <ListSkeleton />
  if (sessions.isError) return <Notice>{problemText(sessions.error)}</Notice>
  if (sessions.data.length === 0)
    return (
      <Notice>
        No session this week.{" "}
        {week === weekToShow(null, now) ? "Your club's admin posts each Sunday." : "Try the week before."}
      </Notice>
    )

  return (
    <ol aria-label="Sessions this week" className="mt-6 flex flex-col gap-3">
      {sessions.data.map((s) => (
        <li key={s.id}>
          <Fixture session={s} now={now} />
        </li>
      ))}
    </ol>
  )
}

function Fixture({ session, now }: { session: SessionSummary; now: Date }) {
  const when = describeSession(session)
  const cancelled = session.status === "Cancelled"
  const ahead = startOf(session).getTime() > now.getTime()
  const tag = cancelled ? "Called off" : ahead ? "Coming up" : "Played"
  return (
    <article
      aria-label={`${when.weekday}, ${when.month} ${when.day}: ${tag}`}
      className="relative grid grid-cols-[auto_1fr] items-center gap-x-5 overflow-hidden rounded-lg bg-card py-4 pl-5 pr-4 ring-1 ring-rule sm:grid-cols-[auto_1fr_auto] md:pl-6"
    >
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", cancelled ? "bg-live" : ahead ? "bg-shuttle" : "bg-primary")} />
      <time dateTime={when.dateTimeAttr} className="flex w-14 flex-col items-center">
        <span className={cn("display figures text-5xl leading-none", cancelled ? "text-muted-foreground line-through decoration-live decoration-2" : "text-foreground")}>
          {when.day}
        </span>
        <span className="label mt-1 text-muted-foreground">{when.month}</span>
      </time>
      <div className="min-w-0">
        <p className={cn("label", cancelled ? "text-live" : ahead ? "text-shuttle" : "text-primary")}>{tag}</p>
        <p className="mt-1 truncate font-semibold text-foreground">
          {when.weekday} · {when.time}
        </p>
        <p className="text-sm break-words text-muted-foreground">{session.venue}</p>
      </div>
      <p className="figures col-span-2 mt-3 border-t border-rule pt-3 text-sm text-muted-foreground sm:col-span-1 sm:mt-0 sm:border-0 sm:pt-0 sm:text-right">
        <span className="label mr-2 sm:mr-0 sm:block">Fee</span>
        <span className="display text-2xl text-foreground">{when.fee}</span>
      </p>
      {!cancelled && <Turnout id={session.id} started={!ahead} />}
    </article>
  )
}

// Your answer and the club's tally for one listed session (P1-015.3), from
// GET /sessions/{id}: the same query the home card uses, so this Sunday is
// fetched once. A called-off Sunday has no turnout to show, so it isn't asked.
function Turnout({ id, started }: { id: string; started: boolean }) {
  const apiFetch = useApiFetch()
  const details = useQuery({
    queryKey: detailsKey(id),
    queryFn: () => apiFetch<SessionDetails>(`/sessions/${id}`),
    retry: false,
  })

  const frame = "col-span-2 mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-dashed border-rule pt-3 sm:col-span-3"
  if (details.isPending)
    return (
      <Skeleton label="Loading the turnout" className="col-span-2 mt-3 border-t border-dashed border-rule pt-3 sm:col-span-3">
        <span className="flex items-center justify-between gap-4">
          <SkeletonBlock className="h-4 w-24" />
          <SkeletonBlock className="h-4 w-40 max-w-[50%]" />
        </span>
      </Skeleton>
    )
  if (details.isError) return <p className={cn(frame, "text-sm text-muted-foreground")}>Answers aren&apos;t available right now.</p>

  const { myRsvp, rsvpCounts } = details.data
  const tone = myRsvp === "Yes" ? "text-primary" : myRsvp === "Maybe" ? "text-shuttle" : "text-muted-foreground"
  return (
    <div className={frame}>
      <p className={cn("label flex items-center gap-2", tone)}>
        <span aria-hidden className={cn("size-2 rounded-full", myRsvp === "Yes" ? "bg-primary" : myRsvp === "Maybe" ? "bg-shuttle" : "ring-1 ring-current")} />
        {answerLine(myRsvp, started)}
      </p>
      <dl aria-label="Answers" className="figures flex items-baseline gap-4 text-sm text-muted-foreground">
        <Count label="In" value={rsvpCounts.yes} tone="text-primary" />
        <Count label="Maybe" value={rsvpCounts.maybe} tone="text-shuttle" />
        <Count label="Out" value={rsvpCounts.no} tone="text-foreground" />
      </dl>
    </div>
  )
}

function Count({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    // The figure reads first on screen; dt stays first in the markup, as a dl needs.
    <div className="flex flex-row-reverse items-baseline justify-end gap-1.5">
      <dt className="label">{label}</dt>
      <dd className={cn("display text-xl leading-none", tone)}>{value}</dd>
    </div>
  )
}

function ListSkeleton() {
  return (
    <Skeleton label="Loading the week" className="mt-6">
      <span className="flex flex-col gap-3">
        <span className="flex items-center gap-5 rounded-lg bg-card py-4 pl-5 pr-4 ring-1 ring-rule md:pl-6">
          <SkeletonBlock className="h-14 w-14" />
          <span className="block flex-1 space-y-2">
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="h-5 w-48 max-w-full" />
            <SkeletonBlock className="h-4 w-36 max-w-full" />
          </span>
        </span>
      </span>
    </Skeleton>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="mt-6 rounded-lg bg-card p-5 text-muted-foreground ring-1 ring-rule md:p-8">{children}</p>
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in to see the club's Sundays."
    if (error.status === 403) return "You're not on this club's roster yet. Your club's admin adds you."
    if (error.status === 400 || error.status === 404) return "Sessions aren't open at this address yet."
  }
  return "Couldn't reach the club right now."
}
