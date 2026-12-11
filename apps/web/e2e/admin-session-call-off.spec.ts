import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"

// P1-037.3 — calling off the next session from the roll call on /admin. The
// clock is fixed on Wednesday 25 November 2026; the next session is Sunday
// the 29th. The stub keeps the session as the API would, so a call-off (or a
// session deleted meanwhile, 404) shows on the refetch.

const NOW = new Date(2026, 10, 25, 10, 0)

type Stored = { id: string; date: string; startTime: string; venue: string; feeCents: number; status: "Scheduled" | "Cancelled" } | null

async function open(page: Page, { cancelStatus = 204 }: { cancelStatus?: number } = {}) {
  const cancels: string[] = []
  let stored: Stored = { id: "s48", date: "2026-11-29", startTime: "07:00:00", venue: "Eastside Rec Center", feeCents: 1500, status: "Scheduled" }
  await page.clock.setFixedTime(NOW)
  await page.route("**/api/me", (route) => route.fulfill({ json: { userId: "admin", sessionId: "s", organization: null, tenantRole: "tenant-admin" } }))
  await page.route(
    (url) => url.pathname === "/api/sessions",
    (route) => {
      const week = new URL(route.request().url()).searchParams.get("week")
      return route.fulfill({ json: stored && week === "2026-W48" ? [stored] : [] })
    },
  )
  await page.route(
    (url) => url.pathname === "/api/sessions/s48/cancel",
    (route) => {
      cancels.push(route.request().method())
      if (cancelStatus === 404) stored = null
      if (cancelStatus >= 400) return route.fulfill({ status: cancelStatus, json: { status: cancelStatus }, contentType: "application/problem+json" })
      stored = { ...stored!, status: "Cancelled" }
      return route.fulfill({ status: 204 })
    },
  )
  await page.route((url) => /^\/api\/sessions\/s48\/(rsvps|payments)$/.test(url.pathname), (route) => route.fulfill({ json: [] }))
  await page.goto("/admin")
  await answerCookieBanner(page)
  const panel = page.getByRole("region", { name: "Roll call" })
  await expect(panel).toContainText("Eastside Rec Center")
  return { cancels, panel, confirm: panel.getByRole("group", { name: "Call off the session" }) }
}

const callOff = (page: Page) => page.getByRole("region", { name: "Roll call" }).getByRole("button", { name: "Call off this session" })

test("Call off asks first, says it's for good, and holds the focus on Keep it", async ({ page }) => {
  const { cancels, confirm } = await open(page)
  await callOff(page).click()

  await expect(confirm).toContainText("Call off Sunday, Nov 29?")
  await expect(confirm).toContainText("It can't be brought back")
  await expect(confirm.getByRole("button", { name: "Keep it" })).toBeFocused()
  expect(cancels).toEqual([])
})

test("Keep it backs out and sends nothing", async ({ page }) => {
  const { cancels, panel, confirm } = await open(page)
  await callOff(page).click()
  await confirm.getByRole("button", { name: "Keep it" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(callOff(page)).toBeVisible()
  expect(cancels).toEqual([])
  await expect(panel).not.toContainText("called off")
})

test("confirming calls it off once, and the roll call shows it", async ({ page }) => {
  const { cancels, panel, confirm } = await open(page)
  await callOff(page).click()
  await confirm.getByRole("button", { name: "Yes, call it off" }).click()

  await expect(panel.getByRole("status")).toHaveText("Called off Sunday, Nov 29. Members see it on their home page; post a notice below to say why.")
  await expect(panel).toContainText("called off. Nobody to chase.")
  expect(cancels).toEqual(["POST"])
})

test("a 404 says the session is gone, and the roll call shows an empty board", async ({ page }) => {
  const { panel, confirm } = await open(page, { cancelStatus: 404 })
  await callOff(page).click()
  await confirm.getByRole("button", { name: "Yes, call it off" }).click()
  await expect(panel.getByRole("status")).toHaveText(/no longer on the board/)
  await expect(panel).toContainText("No session on the board this week or next.")
})

test("a 403 is explained and the question stays open", async ({ page }) => {
  const { confirm } = await open(page, { cancelStatus: 403 })
  await callOff(page).click()
  await confirm.getByRole("button", { name: "Yes, call it off" }).click()
  await expect(confirm.getByRole("alert")).toHaveText("Only the club's admins can call off a session.")
  await expect(confirm.getByRole("button", { name: "Keep it" })).toBeVisible()
})
