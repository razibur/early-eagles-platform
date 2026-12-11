import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { fromSession } from "../lib/sessions/session-form"

// P1-037.2 — changing the next session from the roll call on /admin. The
// clock is fixed on Wednesday 25 November 2026; the next session is Sunday
// the 29th. The stub keeps the session as the API would, so a save, a
// called-off session (409) or a deleted one (404) shows on the refetch.

const NOW = new Date(2026, 10, 25, 10, 0)

type Stored = { id: string; date: string; startTime: string; venue: string; feeCents: number; status: "Scheduled" | "Cancelled" } | null

async function open(page: Page, { putStatus = 204, feeCents = 1500 }: { putStatus?: number; feeCents?: number } = {}) {
  const sent: Record<string, unknown>[] = []
  let stored: Stored = { id: "s48", date: "2026-11-29", startTime: "07:00:00", venue: "Eastside Rec Center", feeCents, status: "Scheduled" }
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
    (url) => url.pathname === "/api/sessions/s48",
    (route) => {
      if (route.request().method() !== "PUT") return route.fallback()
      const body = route.request().postDataJSON()
      sent.push(body)
      if (putStatus === 409 && stored) stored = { ...stored, status: "Cancelled" }
      if (putStatus === 404) stored = null
      if (putStatus >= 400) return route.fulfill({ status: putStatus, json: { status: putStatus }, contentType: "application/problem+json" })
      stored = { ...stored!, ...body, startTime: `${body.startTime}:00` }
      return route.fulfill({ status: 204 })
    },
  )
  await page.route((url) => /^\/api\/sessions\/s48\/(rsvps|payments)$/.test(url.pathname), (route) => route.fulfill({ json: [] }))
  await page.goto("/admin")
  await answerCookieBanner(page)
  const panel = page.getByRole("region", { name: "Roll call" })
  await expect(panel).toContainText("Eastside Rec Center")
  return { sent, panel, form: panel.getByRole("form", { name: "Edit the session" }) }
}

const edit = (page: Page) => page.getByRole("region", { name: "Roll call" }).getByRole("button", { name: "Edit this session" })

test("Edit opens the form with the session as it stands", async ({ page }) => {
  const { form } = await open(page, { feeCents: 1250 })
  await edit(page).click()
  await expect(form.getByLabel("Day")).toHaveValue("2026-11-29")
  await expect(form.getByLabel("Starts")).toHaveValue("07:00")
  await expect(form.getByLabel("Venue")).toHaveValue("Eastside Rec Center")
  await expect(form.getByLabel("Fee")).toHaveValue("12.50")
})

test("saving sends every field, exact, and the roll call shows the change", async ({ page }) => {
  const { sent, panel, form } = await open(page)
  await edit(page).click()
  await form.getByLabel("Starts").fill("08:30")
  await form.getByLabel("Venue").fill("  Westside Gym ")
  await form.getByRole("button", { name: "Save changes" }).click()

  await expect(panel.getByRole("status")).toHaveText("Saved. Members see the new details.")
  expect(sent).toEqual([{ date: "2026-11-29", startTime: "08:30", venue: "Westside Gym", feeCents: 1500 }])
  await expect(form).toHaveCount(0)
  await expect(panel).toContainText("8:30 AM · Westside Gym")
})

test("Close leaves the session as it was and sends nothing", async ({ page }) => {
  const { sent, panel, form } = await open(page)
  await edit(page).click()
  await form.getByLabel("Venue").fill("Somewhere else")
  await form.getByRole("button", { name: "Close" }).click()
  await expect(form).toHaveCount(0)
  await expect(panel).toContainText("Eastside Rec Center")
  expect(sent).toEqual([])
})

test("a bad fee is refused in the form", async ({ page }) => {
  const { sent, form } = await open(page)
  await edit(page).click()
  await form.getByLabel("Fee").fill("free")
  await form.getByRole("button", { name: "Save changes" }).click()
  await expect(form.getByRole("alert")).toHaveText("The fee is dollars and cents, from 0 (free) up to $1,000.")
  expect(sent).toEqual([])
})

test("a 409 says the session was called off, and the roll call shows it", async ({ page }) => {
  const { panel, form } = await open(page, { putStatus: 409 })
  await edit(page).click()
  await form.getByRole("button", { name: "Save changes" }).click()
  await expect(panel.getByRole("status")).toHaveText(/called off meanwhile/)
  await expect(panel).toContainText("called off. Nobody to chase.")
})

test("a 404 says the session is gone, and the roll call shows an empty board", async ({ page }) => {
  const { panel, form } = await open(page, { putStatus: 404 })
  await edit(page).click()
  await form.getByRole("button", { name: "Save changes" }).click()
  await expect(panel.getByRole("status")).toHaveText(/no longer on the board/)
  await expect(panel).toContainText("No session on the board this week or next.")
})

test("a 403 is explained and the form stays open with the changes", async ({ page }) => {
  const { form } = await open(page, { putStatus: 403 })
  await edit(page).click()
  await form.getByLabel("Venue").fill("Westside Gym")
  await form.getByRole("button", { name: "Save changes" }).click()
  await expect(form.getByRole("alert")).toHaveText("Only the club's admins can change sessions.")
  await expect(form.getByLabel("Venue")).toHaveValue("Westside Gym")
})

test.describe("editor rules", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("a session becomes the form's values", () => {
    const base = { date: "2026-11-29", startTime: "07:15:00", venue: "Gym" }
    expect(fromSession({ ...base, feeCents: 1500 })).toEqual({ date: "2026-11-29", startTime: "07:15", venue: "Gym", fee: "15" })
    expect(fromSession({ ...base, feeCents: 1250 }).fee).toBe("12.50")
    expect(fromSession({ ...base, feeCents: 5 }).fee).toBe("0.05")
    expect(fromSession({ ...base, feeCents: 0 }).fee).toBe("0")
  })
})
