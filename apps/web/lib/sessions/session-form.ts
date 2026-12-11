import { ApiError } from "@/lib/api/client"

// The admin's session form (P1-037). Pure, so the browser tests can check the
// rules without a server. Limits mirror the API's Session entity: venue up to
// 200 characters, fee from free up to $1,000 (100,000 cents).

export const VENUE_MAX = 200
export const FEE_MAX_CENTS = 100_000
export const DEFAULT_FEE = "15"
export const DEFAULT_START = "07:00"

export type SessionFormValues = { date: string; startTime: string; venue: string; fee: string }
export type SessionPayload = { date: string; startTime: string; venue: string; feeCents: number }

/** The coming Sunday as YYYY-MM-DD on the local calendar; today when today is a Sunday. */
export function comingSunday(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/**
 * Dollars as typed ("15", "12.5", "$12.50", "0") to cents; null for anything
 * else: negative, more than two decimals, over the cap, or not a number.
 * Parsed by hand so 0.1 + 0.2 floating error can't shave a cent.
 */
export function feeToCents(text: string): number | null {
  const m = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim())
  if (!m) return null
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))
  return cents <= FEE_MAX_CENTS ? cents : null
}

/** The body for POST /sessions, or the first thing wrong with the form in words. */
export function toPayload(values: SessionFormValues): { payload: SessionPayload } | { problem: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) return { problem: "Pick the day." }
  if (!/^\d{2}:\d{2}$/.test(values.startTime)) return { problem: "Pick a start time." }
  const venue = values.venue.trim()
  if (!venue) return { problem: "Say where you're playing." }
  if (venue.length > VENUE_MAX) return { problem: `Keep the venue to ${VENUE_MAX} characters.` }
  const feeCents = feeToCents(values.fee)
  if (feeCents === null) return { problem: "The fee is dollars and cents, from 0 (free) up to $1,000." }
  return { payload: { date: values.date, startTime: values.startTime, venue, feeCents } }
}

/** What went wrong posting a session, in words. */
export function sessionProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return "The API refused those details. Check the day, time, venue and fee."
    if (error.status === 401) return "Sign in again to post."
    if (error.status === 403) return "Only the club's admins can post sessions."
    if (error.status === 404) return "Sessions aren't open at this address yet."
  }
  return "Couldn't post the session. Try again."
}

/** A session as the form's values, for editing (P1-037.2): "07:00:00" → "07:00", 1250 → "12.50". */
export function fromSession(session: { date: string; startTime: string; venue: string; feeCents: number }): SessionFormValues {
  const fee = session.feeCents % 100 === 0 ? String(session.feeCents / 100) : (session.feeCents / 100).toFixed(2)
  return { date: session.date, startTime: session.startTime.slice(0, 5), venue: session.venue, fee }
}

/** What went wrong saving changes to a session, in words. 404 and 409 mean the board moved on. */
export function editProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return "This session was called off meanwhile, so it can't be changed. The roll call has been refreshed."
    if (error.status === 404) return "This session is no longer on the board. The roll call has been refreshed."
    if (error.status === 401) return "Sign in again to save."
    if (error.status === 403) return "Only the club's admins can change sessions."
    if (error.status === 400) return "The API refused those details. Check the day, time, venue and fee."
  }
  return "Couldn't save the changes. Try again."
}
