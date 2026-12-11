import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { quietHome } from "./support/quiet-home"

// P1-038.1 — one card's crash stays in that card. The API is stubbed to
// answer in shapes the cards don't expect; the crashed card shows the
// boundary's message and the rest of the page keeps working. Clock fixed on
// Wednesday 25 November 2026; the next session is Sunday the 29th.

const NOW = new Date(2026, 10, 25, 10, 0)
const session = { id: "s48", date: "2026-11-29", startTime: "07:00:00", venue: "Eastside Rec Center", feeCents: 1500, status: "Scheduled" }
const details = { ...session, rsvpCounts: { yes: 3, no: 1, maybe: 0 }, myRsvp: null, myPayment: null }

const weekOf = (route: { request(): { url(): string } }) => new URL(route.request().url()).searchParams.get("week")

test("on the home page, a broken This Sunday answer costs only that card, and Try again recovers", async ({ page }) => {
  let broken = true
  await quietHome(page)
  await page.clock.setFixedTime(NOW)
  await page.route((url) => url.pathname === "/api/sessions", (route) => route.fulfill({ json: weekOf(route) === "2026-W48" ? [session] : [] }))
  // {} has no rsvpCounts: the card throws while rendering it.
  await page.route((url) => url.pathname === "/api/sessions/s48", (route) => route.fulfill({ json: broken ? {} : details }))
  await page.goto("/")
  await answerCookieBanner(page)

  const alert = page.getByRole("alert").filter({ hasText: "This Sunday" })
  await expect(alert).toContainText("This part of the page couldn't load.")
  await expect(page.getByText("This page couldn’t load")).toHaveCount(0)
  await expect(page.getByText("You're not on this year's standings yet.")).toBeVisible()

  broken = false
  await alert.getByRole("button", { name: "Try again" }).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByRole("button", { name: /I'm in/ })).toBeVisible()
})

async function openAdmin(page: Page, { rsvps, payments }: { rsvps: unknown; payments: unknown }) {
  await page.clock.setFixedTime(NOW)
  await page.route("**/api/me", (route) => route.fulfill({ json: { userId: "admin", sessionId: "s", organization: null, tenantRole: "tenant-admin" } }))
  await page.route((url) => url.pathname === "/api/sessions", (route) => route.fulfill({ json: weekOf(route) === "2026-W48" ? [session] : [] }))
  await page.route((url) => url.pathname === "/api/sessions/s48/rsvps", (route) => route.fulfill({ json: rsvps }))
  await page.route((url) => url.pathname === "/api/sessions/s48/payments", (route) => route.fulfill({ json: payments }))
  await page.route((url) => url.pathname === "/api/members/notifications", (route) => route.fulfill({ json: [] }))
  await page.goto("/admin")
  await answerCookieBanner(page)
}

test("on /admin, a roll call that crashes leaves the dues desk and both forms working", async ({ page }) => {
  // A null row: the roll call throws reading its answer.
  await openAdmin(page, { rsvps: [null], payments: [] })

  await expect(page.getByRole("alert").filter({ hasText: "Roll call" })).toContainText("This part of the page couldn't load.")
  await expect(page.getByText("All settled. Nothing to check.")).toBeVisible()
  await expect(page.getByRole("form", { name: "Post a session" })).toBeVisible()
  await expect(page.getByRole("form", { name: "Post a notice" })).toBeVisible()
})

test("on /admin, a payments answer that isn't a list is an error in words, not a crash", async ({ page }) => {
  await openAdmin(page, { rsvps: [], payments: { unexpected: true } })

  await expect(page.getByRole("heading", { name: "Dues desk" })).toBeVisible()
  await expect(page.getByRole("region", { name: "Dues desk" }).getByText("Couldn't reach the club right now.")).toBeVisible()
  await expect(page.getByRole("alert").filter({ hasText: "This part of the page couldn't load." })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Roll call" })).toContainText("No members on the roster yet.")
  await expect(page.getByRole("form", { name: "Post a session" })).toBeVisible()
})
