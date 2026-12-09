import { expect, test, type Page } from "@playwright/test"

import { rank, yearOf, type StandingRow } from "../lib/roster/standings"

// P1-032.2 — your year on the member home, from your row in
// GET /leaderboard?period=year. /leaderboard, /me and /announcements are stubbed.

const row = (id: string, sessionsAttended: number, timesPaid: number, lastPlayed: string | null): StandingRow => ({
  clerkUserId: id,
  displayName: id,
  imageUrl: null,
  sessionsAttended,
  timesPaid,
  lastPlayed,
})

const board = [row("u1", 40, 38, "2026-11-22"), row("u2", 31, 31, "2026-11-22"), row("u3", 31, 31, "2026-11-15"), row("u4", 0, 0, null)]

type Stub = { status: number; body: unknown }
const fulfil = (s: Stub) => ({ status: s.status, json: s.body, contentType: s.status < 400 ? "application/json" : "application/problem+json" })

async function open(page: Page, me = "u3", leaderboard: Stub = { status: 200, body: board }, meStub?: Stub) {
  let asked = 0
  await page.route((url) => url.pathname === "/api/announcements", (route) => route.fulfill(fulfil({ status: 200, body: { items: [], nextCursor: null } })))
  await page.route("**/api/me", (route) => route.fulfill(fulfil(meStub ?? { status: 200, body: { userId: me, sessionId: "s", organization: null, tenantRole: "member" } })))
  await page.route(
    (url) => url.pathname === "/api/leaderboard",
    (route) => {
      asked++
      return route.fulfill(fulfil(leaderboard))
    },
  )
  await page.goto("/")
  return { card: page.getByRole("region", { name: "Your year" }), asked: () => asked }
}

const figure = (card: ReturnType<Page["getByRole"]>, label: string) => card.getByRole("term").filter({ hasText: label }).locator("xpath=following-sibling::dd[1]")

test("your place, Sundays played, times paid and last played", async ({ page }) => {
  const { card } = await open(page)

  await expect(figure(card, "Place")).toHaveText("2")
  await expect(card.getByText("of 4 · tied")).toBeVisible()
  await expect(figure(card, "Played")).toHaveText("31")
  await expect(figure(card, "Paid")).toHaveText("31")
  await expect(card).toContainText("Last played Nov 15.")
  await expect(card.getByRole("link", { name: "Full standings →" })).toHaveAttribute("href", "/roster")
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0)
})

test("a place of your own isn't marked tied; no Sundays yet says so", async ({ page }) => {
  const { card } = await open(page, "u4")

  await expect(figure(card, "Place")).toHaveText("4")
  await expect(card.getByText("of 4", { exact: true })).toBeVisible()
  await expect(card).toContainText("Not played yet this year.")
})

test("not on the standings says so", async ({ page }) => {
  const { card } = await open(page, "u_new")
  await expect(card.getByText("You're not on this year's standings yet.")).toBeVisible()
})

test("the roster reuses the home page's answer", async ({ page }) => {
  const { card, asked } = await open(page)
  await expect(figure(card, "Place")).toHaveText("2")
  await card.getByRole("link", { name: "Full standings →" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "The standings" })).toBeVisible()
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(4)
  // Same query key and shape, and fresh for 60 s (query-provider): the roster renders from the cache.
  expect(asked()).toBe(1)
})

for (const [status, message] of [
  [401, "Sign in to see your year."],
  [403, "You're not on this club's roster yet. Your club's admin adds you."],
  [404, "The standings aren't open at this address yet."],
  [500, "Couldn't reach the club right now."],
] as const) {
  test(`a ${status} from the leaderboard is explained`, async ({ page }) => {
    const { card } = await open(page, "u3", { status, body: { status } })
    await expect(card.getByText(message)).toBeVisible()
    await expect(card.getByRole("link", { name: "Full standings →" })).toBeVisible()
  })
}

test("a /me failure is explained too", async ({ page }) => {
  const { card } = await open(page, "u3", undefined, { status: 401, body: { status: 401 } })
  await expect(card.getByText("Sign in to see your year.")).toBeVisible()
})

test("yearOf finds your row, the field size and ties", ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure; run once")
  const ranked = rank(board)
  expect(yearOf(ranked, "u1")).toMatchObject({ of: 4, tied: false, row: { rank: 1 } })
  expect(yearOf(ranked, "u2")).toMatchObject({ tied: true, row: { rank: 2 } })
  expect(yearOf(ranked, "nobody")).toBeNull()
})
