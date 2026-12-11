import { isoWeekOf } from "@/lib/sessions/next-session"

// The week navigator's arithmetic (P1-015.1). A week is an ISO 8601 week
// string, `2026-W48`, the same key the API lists sessions by. Weeks run Monday
// to Sunday, so the club's Sunday ends its week. The navigator goes back
// through history but never past this week (project scope: "future-day arrow
// greyed when at today"); the next session is the home card's job. Pure, so
// the browser tests can check it without a server.

const WEEK = /^(\d{4})-W(\d{2})$/
const DAY_MS = 86_400_000

/** The Monday a valid ISO week starts on, on the local calendar; null for anything else. */
export function mondayOf(week: string): Date | null {
  const match = WEEK.exec(week)
  if (!match) return null
  const [year, number] = [Number(match[1]), Number(match[2])]
  // 4 January is always in week 1.
  const jan4 = new Date(year, 0, 4)
  const monday = new Date(year, 0, 4 - ((jan4.getDay() || 7) - 1) + (number - 1) * 7)
  // Week 53 exists only in some years; anything that lands in another week is invalid.
  return number >= 1 && isoWeekOf(monday) === week ? monday : null
}

/** The Sunday that ends a valid ISO week. */
export function sundayOf(week: string): Date | null {
  const monday = mondayOf(week)
  return monday && new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)
}

/** The week `count` weeks after `week` (before, when negative). */
export function shiftWeek(week: string, count: number): string {
  const monday = mondayOf(week)
  if (!monday) throw new Error(`Not an ISO week: ${week}`)
  return isoWeekOf(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + count * 7))
}

/** Whole weeks from `week` back to the week `now` is in: 0 this week, 1 last week, negative ahead. */
export function weeksAgo(week: string, now: Date): number {
  const monday = mondayOf(week)
  const current = mondayOf(isoWeekOf(now))!
  if (!monday) throw new Error(`Not an ISO week: ${week}`)
  // On calendar dates in UTC, so a daylight-saving change can't shave an hour off.
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.round((utc(current) - utc(monday)) / DAY_MS / 7)
}

/**
 * The week to show for a `?week=` value: the value itself when it's a real
 * week no later than now's; otherwise (missing, malformed, or in the future)
 * this week.
 */
export function weekToShow(requested: string | null, now: Date): string {
  if (requested && mondayOf(requested) && weeksAgo(requested, now) >= 0) return requested
  return isoWeekOf(now)
}

/** "This week", "Last week", "3 weeks ago". */
export function weekCaption(week: string, now: Date): string {
  const ago = weeksAgo(week, now)
  if (ago === 0) return "This week"
  if (ago === 1) return "Last week"
  return `${ago} weeks ago`
}

/** "Wednesday, January 1, 2025": the club's long date. */
export function formatLongDate(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
}

/**
 * The member's answer as a listed session reads it (P1-015.3). A Sunday that
 * has started reads in the past tense, and a yes on it is "played", the same
 * rule the leaderboard and dues use.
 */
export function answerLine(answer: "Yes" | "Maybe" | "No" | null, started: boolean): string {
  if (started) {
    if (answer === "Yes") return "You played"
    if (answer === "No") return "You were out"
    if (answer === "Maybe") return "You said maybe"
    return "No answer"
  }
  if (answer === "Yes") return "You're in"
  if (answer === "No") return "You're out"
  if (answer === "Maybe") return "You're a maybe"
  return "No answer yet"
}
