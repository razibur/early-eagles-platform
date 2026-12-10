// What the member still owes, as GET /me/dues returns it (P1-032.3): the
// Sundays they played with a fee and no confirmed payment, oldest first, and
// the total. Pure helpers so the wording is testable without a browser.

import type { ApiFetch } from "@/lib/api/client"

export type DuePayment = { status: "Reported" | "Rejected"; amountCents: number; rejectionReason: string | null }

export type DueSession = {
  sessionId: string
  /** ISO date, "2026-11-22". */
  date: string
  startTime: string
  venue: string
  amountCents: number
  payment: DuePayment | null
}

export type MyDues = { sessions: DueSession[]; totalCents: number }

/** Query key for your dues; a payment report from the list refreshes it. */
export const MY_DUES_KEY = ["me", "dues"] as const

export function isMyDues(value: unknown): value is MyDues {
  if (typeof value !== "object" || value === null) return false
  const dues = value as Record<string, unknown>
  return (
    typeof dues.totalCents === "number" &&
    Array.isArray(dues.sessions) &&
    dues.sessions.every((s) => typeof s === "object" && s !== null && typeof s.sessionId === "string" && typeof s.date === "string" && typeof s.amountCents === "number")
  )
}

export async function fetchMyDues(apiFetch: ApiFetch): Promise<MyDues> {
  const dues = await apiFetch<unknown>("/me/dues")
  if (!isMyDues(dues)) throw new Error("Unexpected dues")
  return dues
}

/** "Sun, Nov 22" for an ISO date, with the year when it isn't `now`'s. Read as a calendar date. */
export function formatDueDate(iso: string, now: Date = new Date()): string {
  const [year, month, day] = iso.split("-").map(Number)
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: year === now.getFullYear() ? undefined : "numeric",
  })
}

/** "2 Sundays to settle", plus how many are waiting for the admin. */
export function dueSummary(sessions: DueSession[]): string {
  const waiting = sessions.filter((s) => s.payment?.status === "Reported").length
  const count = sessions.length === 1 ? "1 Sunday to settle" : `${sessions.length} Sundays to settle`
  if (waiting === 0) return count
  if (waiting === sessions.length) return `${count}, all waiting for your admin`
  return `${count}, ${waiting} waiting for your admin`
}
