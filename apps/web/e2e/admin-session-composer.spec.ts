import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { ApiError } from "../lib/api/client"
import { comingSunday, feeToCents, sessionProblem, toPayload } from "../lib/sessions/session-form"

// P1-037.1 — posting a session from /admin. The clock is fixed on Wednesday
// 25 November 2026, so the coming Sunday is the 29th. /me, POST /sessions and
// GET /sessions are stubbed; the stub keeps what was posted, so the roll call
// finds it as the API would. Other /admin panels hit the echo API and show
// their own errors, which these tests ignore.

const NOW = new Date(2026, 10, 25, 10, 0)

async function open(page: Page, { role = "tenant-admin", postStatus = 201 }: { role?: string; postStatus?: number } = {}) {
  const posted: Record<string, unknown>[] = []
  await page.clock.setFixedTime(NOW)
  await page.route("**/api/me", (route) => route.fulfill({ json: { userId: "admin", sessionId: "s", organization: null, tenantRole: role } }))
  await page.route(
    (url) => url.pathname === "/api/sessions",
    (route) => {
      if (route.request().method() === "POST") {
        if (postStatus >= 400) return route.fulfill({ status: postStatus, json: { status: postStatus }, contentType: "application/problem+json" })
        posted.push(route.request().postDataJSON())
        return route.fulfill({ status: 201, json: { id: `p${posted.length}` } })
      }
      const week = new URL(route.request().url()).searchParams.get("week")
      const list = week === "2026-W48" ? posted.map((p, i) => ({ id: `p${i + 1}`, ...p, startTime: `${p.startTime}:00`, status: "Scheduled" })) : []
      return route.fulfill({ json: list })
    },
  )
  await page.route((url) => /^\/api\/sessions\/p\d+\/rsvps$/.test(url.pathname), (route) => route.fulfill({ json: [] }))
  await page.route((url) => /^\/api\/sessions\/p\d+\/payments$/.test(url.pathname), (route) => route.fulfill({ json: [] }))
  await page.goto("/admin")
  await answerCookieBanner(page)
  return { posted, form: page.getByRole("form", { name: "Post a session" }) }
}

test("the form opens on the coming Sunday at 7, for $15", async ({ page }) => {
  const { form } = await open(page)
  await expect(form.getByLabel("Day")).toHaveValue("2026-11-29")
  await expect(form.getByLabel("Starts")).toHaveValue("07:00")
  await expect(form.getByLabel("Fee")).toHaveValue("15")
  await expect(form).toContainText("Sunday, Nov 29 · 7:00 AM · $15")
})

test("an admin posts a session; the body is exact and the roll call picks it up", async ({ page }) => {
  const { posted, form } = await open(page)
  const rollCall = page.getByRole("region", { name: "Roll call" })
  await expect(page.getByText("No session on the board this week or next.")).toBeVisible()

  await form.getByLabel("Starts").fill("07:15")
  await form.getByLabel("Venue").fill("  Eastside Rec Center  ")
  await form.getByLabel("Fee").fill("12.50")
  await form.getByRole("button", { name: "Post session" }).click()

  await expect(form.getByRole("status")).toHaveText("Posted Sunday, Nov 29 at 7:15 AM.")
  expect(posted).toEqual([{ date: "2026-11-29", startTime: "07:15", venue: "Eastside Rec Center", feeCents: 1250 }])
  await expect(form.getByLabel("Venue")).toHaveValue("")
  await expect(page.getByText("No session on the board this week or next.")).toHaveCount(0)
  await expect(rollCall).toContainText("Nov 29")
})

test("the roll call's empty state points to the form", async ({ page }) => {
  await open(page)
  await page.getByRole("link", { name: "Post one below" }).click()
  await expect(page).toHaveURL(/#post-session$/)
  await expect(page.getByRole("heading", { name: "Post a session" })).toBeInViewport()
})

test("a blank venue or a bad fee is refused before anything is sent", async ({ page }) => {
  const { posted, form } = await open(page)

  await form.getByLabel("Venue").fill("   ")
  await form.getByRole("button", { name: "Post session" }).click()
  await expect(form.getByRole("status")).toHaveText("Say where you're playing.")

  await form.getByLabel("Venue").fill("Eastside Rec Center")
  await form.getByLabel("Fee").fill("12.555")
  await form.getByRole("button", { name: "Post session" }).click()
  await expect(form.getByRole("status")).toHaveText("The fee is dollars and cents, from 0 (free) up to $1,000.")
  expect(posted).toEqual([])
})

test("a free session is sent as 0 cents", async ({ page }) => {
  const { posted, form } = await open(page)
  await form.getByLabel("Venue").fill("Riverside Park")
  await form.getByLabel("Fee").fill("0")
  await expect(form).toContainText("Free")
  await form.getByRole("button", { name: "Post session" }).click()
  await expect(form.getByRole("status")).toHaveText("Posted Sunday, Nov 29 at 7:00 AM.")
  expect(posted).toEqual([{ date: "2026-11-29", startTime: "07:00", venue: "Riverside Park", feeCents: 0 }])
})

for (const status of [400, 403, 404]) {
  test(`a ${status} from the API is explained and the form keeps its values`, async ({ page }) => {
    const { form } = await open(page, { postStatus: status })
    await form.getByLabel("Venue").fill("Eastside Rec Center")
    await form.getByRole("button", { name: "Post session" }).click()
    await expect(form.getByRole("status")).toHaveText(sessionProblem(new ApiError(status, null)))
    await expect(form.getByLabel("Venue")).toHaveValue("Eastside Rec Center")
  })
}

test("a member doesn't get the form", async ({ page }) => {
  const { form } = await open(page, { role: "member" })
  await expect(page.getByText("This page is for the club's admins.")).toBeVisible()
  await expect(form).toHaveCount(0)
})

test.describe("session form rules", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("the coming Sunday, from any day", () => {
    expect(comingSunday(new Date(2026, 10, 25))).toBe("2026-11-29") // Wednesday
    expect(comingSunday(new Date(2026, 10, 29, 6))).toBe("2026-11-29") // Sunday itself
    expect(comingSunday(new Date(2026, 10, 30))).toBe("2026-12-06") // Monday
    expect(comingSunday(new Date(2027, 0, 2))).toBe("2027-01-03") // across the year
  })

  test("fees in dollars become exact cents", () => {
    expect(feeToCents("15")).toBe(1500)
    expect(feeToCents(" $12.5 ")).toBe(1250)
    expect(feeToCents("0.10")).toBe(10)
    expect(feeToCents("0")).toBe(0)
    expect(feeToCents("1000")).toBe(100_000)
    for (const bad of ["", "-5", "1000.01", "12.555", "abc", "1e3", "12,50", "."]) expect(feeToCents(bad), bad).toBeNull()
  })

  test("the payload trims the venue and checks every field", () => {
    expect(toPayload({ date: "2026-11-29", startTime: "07:00", venue: " Gym ", fee: "15" })).toEqual({
      payload: { date: "2026-11-29", startTime: "07:00", venue: "Gym", feeCents: 1500 },
    })
    expect(toPayload({ date: "", startTime: "07:00", venue: "Gym", fee: "15" })).toEqual({ problem: "Pick the day." })
    expect(toPayload({ date: "2026-11-29", startTime: "", venue: "Gym", fee: "15" })).toEqual({ problem: "Pick a start time." })
    expect(toPayload({ date: "2026-11-29", startTime: "07:00", venue: "x".repeat(201), fee: "15" })).toEqual({ problem: "Keep the venue to 200 characters." })
  })
})
