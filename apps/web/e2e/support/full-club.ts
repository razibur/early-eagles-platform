import type { Page } from "@playwright/test"

// A busy club for layout checks (P1-024): long names, a long venue, every
// card with data, because that is what breaks a narrow layout. The clock is
// fixed on Wednesday 25 November 2026 (week 48). Every /api request is
// answered from here; fullClub returns the paths it couldn't answer.

// Every page in the app, for the phone-width sweeps. A new page goes here.
export const PAGES = ["/", "/sessions", "/roster", "/announcements", "/admin", "/insights", "/account", "/settings", "/chat", "/events", "/wall", "/cookies"]

const NOW = new Date(2026, 10, 25, 10, 0) // Wed 25 Nov 2026, week 48
const NEXT_ID = "5e550000-0000-0000-0000-000000000029"
const LAST_ID = "5e550000-0000-0000-0000-000000000022"
const VENUE = "Bangladesh Association Community Sports Hall, Courts 3 & 4 (side door)"
const LONG_NAME = "Mohammad Abdur Rahman Chowdhury"

const session = (id: string, date: string) => ({ id, date, startTime: "07:00:00", venue: VENUE, feeCents: 1500, status: "Scheduled" })
const names = [LONG_NAME, "Abdul Karim", "Rahim Uddin", "Sami Khan", "Tariq Hasan", "Faisal Ahmed", null]
const ids = names.map((_, i) => `u${i + 1}`)

const answers: Record<string, unknown> = {
  "/api/me": { userId: "u1", sessionId: "s", organization: { id: "org", slug: "early-eagles", role: "org:admin" }, tenantRole: "tenant-admin" },
  "/api/whoami": { tenantId: "t", slug: "early-eagles" },
  "/api/me/dues": {
    sessions: [
      { sessionId: LAST_ID, date: "2026-11-22", startTime: "07:00:00", venue: VENUE, amountCents: 1500, payment: null },
      { sessionId: "old", date: "2026-11-15", startTime: "07:00:00", venue: VENUE, amountCents: 1500, payment: { status: "Rejected", amountCents: 1500, rejectionReason: "No Zelle transfer with that reference number on the 15th" } },
    ],
    totalCents: 3000,
  },
  "/api/leaderboard": names.map((displayName, i) => ({ clerkUserId: ids[i], displayName, imageUrl: null, sessionsAttended: 40 - i * 5, timesPaid: 38 - i * 5, lastPlayed: i < 6 ? "2026-11-22" : null })),
  "/api/members": names.map((displayName, i) => ({ clerkUserId: ids[i], displayName, imageUrl: null, role: i === 0 ? "TenantAdmin" : "Member" })),
  "/api/members/notifications": names.map((displayName, i) => ({ clerkUserId: ids[i], displayName, imageUrl: null, devices: [2, 1, 0, 0, 1, 0, 0][i] })),
  "/api/announcements": {
    items: [
      {
        id: "a1",
        title: "Court 3 is closed this Sunday for floor resurfacing, so we're on Court 4",
        body: "Bring indoor shoes.\nhttps://example.org/a-very-long-link-that-should-wrap-rather-than-push-the-page-wider-than-the-phone",
        authorClerkUserId: "u1",
        authorName: LONG_NAME,
        createdAt: "2026-11-21T14:00:00Z",
        comments: [{ id: "c1", authorClerkUserId: "u2", authorName: "Abdul Karim", body: "Thanks", createdAt: "2026-11-21T15:00:00Z" }],
      },
    ],
    nextCursor: null,
  },
  [`/api/sessions/${NEXT_ID}`]: { ...session(NEXT_ID, "2026-11-29"), rsvpCounts: { yes: 12, no: 2, maybe: 3 }, myRsvp: "Yes", myPayment: null },
  [`/api/sessions/${LAST_ID}`]: { ...session(LAST_ID, "2026-11-22"), rsvpCounts: { yes: 14, no: 1, maybe: 0 }, myRsvp: "Yes", myPayment: null },
  [`/api/sessions/${NEXT_ID}/rsvps`]: names.map((displayName, i) => ({ clerkUserId: ids[i], displayName, imageUrl: null, response: (["Yes", null, "Yes", "Maybe", "No", null, null] as const)[i] })),
  [`/api/sessions/${LAST_ID}/payments`]: names.map((displayName, i) => ({
    clerkUserId: ids[i],
    displayName,
    amountCents: 1500,
    status: (["Reported", "Confirmed", "Rejected", null, null, null, null] as const)[i],
    senderName: i < 3 ? "MD A R CHOWDHURY" : null,
    reference: i < 3 ? "ZL-884120019" : null,
    rejectionReason: i === 2 ? "No transfer with that reference." : null,
  })),
  [`/api/sessions/${NEXT_ID}/payments`]: [],
}

const weeks: Record<string, unknown> = {
  "2026-W47": [session(LAST_ID, "2026-11-22")],
  "2026-W48": [session(NEXT_ID, "2026-11-29")],
}

export async function fullClub(page: Page) {
  const unanswered: string[] = []
  await page.clock.setFixedTime(NOW)
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === "/api/sessions") return route.fulfill({ json: weeks[url.searchParams.get("week") ?? ""] ?? [] })
    if (url.pathname in answers) return route.fulfill({ json: answers[url.pathname] })
    unanswered.push(url.pathname)
    return route.fulfill({ status: 404, json: { status: 404 } })
  })
  return unanswered
}
