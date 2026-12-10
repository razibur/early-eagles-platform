import { expect, test, type Page } from "@playwright/test"

import { quietHome } from "./support/quiet-home"
import { FEED_QUERY_KEY, LATEST_PATH, LATEST_QUERY_KEY, type Announcement } from "../lib/announcements/feed"

// P1-032.1 — the newest notice on the member home, from
// GET /announcements?limit=1 (stubbed). Read-only; the board has the rest.

test.use({ timezoneId: "America/New_York" })

const latest: Announcement = {
  id: "a1",
  title: "Court 3 is closed this Sunday",
  body: "Line one.\nLine two.\nLine three.\nLine four.\nLine five.\nLine six.",
  authorClerkUserId: "admin",
  authorName: "Rahim Uddin",
  createdAt: "2026-11-21T14:00:00Z",
  comments: [
    { id: "c1", authorClerkUserId: "u1", authorName: "Sami Khan", body: "Thanks", createdAt: "2026-11-21T15:00:00Z" },
    { id: "c2", authorClerkUserId: "u2", authorName: null, body: "Noted", createdAt: "2026-11-21T16:00:00Z" },
  ],
}

async function open(page: Page, answer: { status: number; body: unknown } = { status: 200, body: { items: [latest], nextCursor: "next" } }) {
  const asked: string[] = []
  await quietHome(page)
  await page.route(
    (url) => url.pathname === "/api/announcements",
    (route) => {
      asked.push(new URL(route.request().url()).search)
      return route.fulfill({ status: answer.status, json: answer.body, contentType: answer.status < 400 ? "application/json" : "application/problem+json" })
    },
  )
  await page.goto("/")
  return { card: page.getByRole("region", { name: "From the club" }), asked }
}

test("the newest notice: title, dateline, a few lines of the body, byline and replies", async ({ page }) => {
  const { card, asked } = await open(page)

  await expect(card.getByText("Court 3 is closed this Sunday")).toBeVisible()
  await expect(card.locator("time")).toHaveText("Sat, Nov 21, 9:00 AM")
  await expect(card).toContainText("— Rahim Uddin · 2 replies")
  // Cut to three lines: the sixth line is in the text but clipped from view.
  const body = card.getByText(/^Line one\./)
  const lineHeight = await body.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight))
  expect((await body.boundingBox())!.height).toBeLessThanOrEqual(lineHeight * 3 + 1)
  await expect(card.getByRole("link", { name: "Notice board →" })).toHaveAttribute("href", "/announcements")
  expect(asked).toEqual(["?limit=1"])
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0)
})

test("a notice with no replies and a departed author", async ({ page }) => {
  const { card } = await open(page, { status: 200, body: { items: [{ ...latest, comments: [], authorName: null }], nextCursor: null } })

  await expect(card).toContainText("— Former member")
  await expect(card).not.toContainText("repl")
})

test("an empty board says so, and still links to it", async ({ page }) => {
  const { card } = await open(page, { status: 200, body: { items: [], nextCursor: null } })

  await expect(card.getByText("No notices yet. When an admin posts one, it shows up here.")).toBeVisible()
  await expect(card.getByRole("link", { name: "Notice board →" })).toBeVisible()
})

for (const [status, message] of [
  [401, "Sign in to read the club's notices."],
  [403, "You're not on this club's roster yet. Your club's admin adds you."],
  [404, "Notices aren't open at this address yet."],
  [500, "Couldn't reach the club right now."],
] as const) {
  test(`a ${status} from the API is explained`, async ({ page }) => {
    const { card } = await open(page, { status, body: { status } })
    await expect(card.getByText(message)).toBeVisible()
    await expect(card.getByRole("link", { name: "Notice board →" })).toBeVisible()
  })
}

test("a new notice or reply that refreshes the board refreshes the home card too", ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure; run once")
  // invalidateQueries({ queryKey: FEED_QUERY_KEY }) matches by prefix.
  expect(LATEST_QUERY_KEY.slice(0, FEED_QUERY_KEY.length)).toEqual([...FEED_QUERY_KEY])
  expect(LATEST_PATH).toBe("/announcements?limit=1")
})
