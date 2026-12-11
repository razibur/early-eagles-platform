import { expect, test, type Page } from "@playwright/test"

import { quietHome } from "./support/quiet-home"

// P1-015.2 — /sessions walks the club's weeks. The clock is fixed on Wednesday
// 25 November 2026, so this week is 2026-W48 (Sunday the 29th, still to come)
// and last week 2026-W47 (Sunday the 22nd, played).

const NOW = new Date(2026, 10, 25, 10, 0)

const session = (id: string, date: string, over: Record<string, unknown> = {}) => ({
  id,
  date,
  startTime: "07:00:00",
  venue: "Eastside Rec Center",
  feeCents: 1500,
  status: "Scheduled",
  ...over,
})

const club: Record<string, unknown[]> = {
  "2026-W48": [session("s48", "2026-11-29")],
  "2026-W47": [session("s47", "2026-11-22")],
  "2026-W46": [session("s46", "2026-11-15", { status: "Cancelled" })],
  "2026-W45": [],
}

async function open(page: Page, path = "/sessions", weeks = club) {
  const asked: string[] = []
  await page.clock.setFixedTime(NOW)
  await page.route(
    (url) => url.pathname === "/api/sessions",
    (route) => {
      const week = new URL(route.request().url()).searchParams.get("week") ?? ""
      asked.push(week)
      return route.fulfill({ status: 200, json: weeks[week] ?? [] })
    },
  )
  await page.goto(path)
  return asked
}

const weeks = (page: Page) => page.getByRole("navigation", { name: "Weeks" })
const sessions = (page: Page) => page.getByRole("list", { name: "Sessions this week" })

test("opens on this week, with the way forward closed", async ({ page }) => {
  await open(page)

  await expect(weeks(page)).toContainText("This week")
  await expect(weeks(page)).toContainText("Week 48")
  await expect(weeks(page).getByRole("heading")).toHaveText("Sunday, November 29, 2026")
  await expect(page.getByRole("button", { name: "Next week" })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Previous week" })).toBeEnabled()
  await expect(sessions(page).getByRole("article")).toHaveAccessibleName("Sunday, Nov 29: Coming up")
  await expect(sessions(page)).toContainText("7:00 AM")
  await expect(sessions(page)).toContainText("Eastside Rec Center")
  await expect(sessions(page)).toContainText("$15")
})

test("the back arrow steps a week into the past and puts it in the address", async ({ page }) => {
  const asked = await open(page)
  await expect(sessions(page)).toBeVisible()

  await page.getByRole("button", { name: "Previous week" }).click()
  await expect(page).toHaveURL(/\/sessions\?week=2026-W47$/)
  await expect(weeks(page)).toContainText("Last week")
  await expect(weeks(page).getByRole("heading")).toHaveText("Sunday, November 22, 2026")
  await expect(sessions(page).getByRole("article")).toHaveAccessibleName("Sunday, Nov 22: Played")
  await expect(page.getByRole("button", { name: "Next week" })).toBeEnabled()

  await page.getByRole("button", { name: "Previous week" }).click()
  await expect(weeks(page)).toContainText("2 weeks ago")
  await expect(sessions(page).getByRole("article")).toHaveAccessibleName("Sunday, Nov 15: Called off")
  expect(asked).toEqual(["2026-W48", "2026-W47", "2026-W46"])
})

test("forward comes back to this week, and the address drops the week", async ({ page }) => {
  await open(page, "/sessions?week=2026-W47")
  await expect(weeks(page)).toContainText("Last week")

  await page.getByRole("button", { name: "Next week" }).click()
  await expect(page).toHaveURL(/\/sessions$/)
  await expect(weeks(page)).toContainText("This week")
  await expect(page.getByRole("button", { name: "Next week" })).toBeDisabled()
})

test("the browser's back button walks back through the weeks visited", async ({ page }) => {
  await open(page)
  await page.getByRole("button", { name: "Previous week" }).click()
  await expect(weeks(page)).toContainText("Last week")

  await page.goBack()
  await expect(page).toHaveURL(/\/sessions$/)
  await expect(weeks(page)).toContainText("This week")
})

for (const asked of ["2026-W50", "2027-W10", "nonsense", "2026-W54"]) {
  test(`?week=${asked} can't look ahead or break the page: it shows this week`, async ({ page }) => {
    const fetched = await open(page, `/sessions?week=${asked}`)
    await expect(weeks(page)).toContainText("This week")
    await expect(page.getByRole("button", { name: "Next week" })).toBeDisabled()
    await expect(sessions(page)).toBeVisible()
    expect(fetched).toEqual(["2026-W48"])
  })
}

test("a week with nothing on says so", async ({ page }) => {
  await open(page, "/sessions?week=2026-W45")
  await expect(page.getByText("No session this week. Try the week before.")).toBeVisible()
})

test("this week with nothing posted says who posts it", async ({ page }) => {
  await open(page, "/sessions", { ...club, "2026-W48": [] })
  await expect(page.getByText("No session this week. Your club's admin posts each Sunday.")).toBeVisible()
})

test("an API refusal is explained", async ({ page }) => {
  await page.clock.setFixedTime(NOW)
  await page.route((url) => url.pathname === "/api/sessions", (route) => route.fulfill({ status: 401, json: { status: 401 } }))
  await page.goto("/sessions")
  await expect(page.getByText("Sign in to see the club's Sundays.")).toBeVisible()
})

test("no sideways scroll at phone width", async ({ page }) => {
  await open(page)
  await expect(sessions(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test("the home card links to the past Sundays", async ({ page }) => {
  await quietHome(page)
  await page.clock.setFixedTime(NOW)
  await page.route(
    (url) => url.pathname === "/api/sessions",
    (route) => route.fulfill({ status: 200, json: new URL(route.request().url()).searchParams.get("week") === "2026-W48" ? club["2026-W48"] : [] }),
  )
  await page.route(
    (url) => url.pathname === "/api/sessions/s48",
    (route) => route.fulfill({ status: 200, json: { ...session("s48", "2026-11-29"), rsvpCounts: { yes: 3, no: 1, maybe: 0 }, myRsvp: null, myPayment: null } }),
  )
  await page.goto("/")

  await page.getByRole("link", { name: "Past Sundays" }).click()
  await expect(page).toHaveURL(/\/sessions$/)
  await expect(weeks(page)).toContainText("This week")
})
