import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { feedPath, formatPosted, isAnnouncementPage, replyCount, type Announcement } from "../lib/announcements/feed"

// P1-020.1 — the club's notice board. GET /announcements is stubbed; pages
// arrive newest first, keyset paged by the API's opaque cursor.

test.use({ timezoneId: "America/New_York" })

const notice = (id: string, title: string, createdAt: string, comments: Announcement["comments"] = [], authorName: string | null = "Rahim Uddin"): Announcement => ({
  id,
  title,
  body: `Body of ${title}.\nSecond line.`,
  authorClerkUserId: "admin",
  authorName,
  createdAt,
  comments,
})

const comment = (id: string, authorName: string | null, body: string) => ({ id, authorClerkUserId: id, authorName, body, createdAt: "2026-11-20T15:00:00Z" })

const firstPage = {
  items: [
    notice("a1", "Court 3 is closed this Sunday", "2026-11-21T14:00:00Z", [comment("c1", "Sami Khan", "Thanks for the heads up"), comment("c2", null, "Noted")]),
    notice("a2", "Shuttles reordered", "2026-11-10T14:00:00Z"),
  ],
  nextCursor: "page-2",
}
const secondPage = { items: [notice("a3", "Welcome to the new season", "2025-09-01T14:00:00Z", [], null)], nextCursor: null }

async function open(page: Page, first: { status: number; body: unknown } = { status: 200, body: firstPage }) {
  const asked: (string | null)[] = []
  await page.route(
    (url) => url.pathname === "/api/announcements",
    (route) => {
      const url = new URL(route.request().url())
      asked.push(url.searchParams.get("cursor"))
      const answer = url.searchParams.get("cursor") === "page-2" ? { status: 200, body: secondPage } : first
      return route.fulfill({ status: answer.status, json: answer.body, contentType: answer.status < 400 ? "application/json" : "application/problem+json" })
    },
  )
  await page.goto("/announcements")
  return asked
}

const titles = (page: Page) => page.getByRole("list", { name: "Club notices" }).getByRole("heading", { level: 2 }).allTextContents()

test("notices newest first, the latest as the lead, with replies", async ({ page }) => {
  await open(page)

  await expect(page.getByRole("heading", { level: 1, name: "From the club" })).toBeVisible()
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("Court 3 is closed this Sunday")
  expect(await titles(page)).toEqual(["Court 3 is closed this Sunday", "Shuttles reordered"])

  const lead = page.getByRole("article", { name: "Court 3 is closed this Sunday" })
  await expect(lead).toContainText("Latest")
  await expect(lead).toContainText("— Rahim Uddin")
  await expect(lead.getByText("Body of Court 3 is closed this Sunday.")).toBeVisible()

  const replies = lead.getByRole("region", { name: "Replies to Court 3 is closed this Sunday" })
  await expect(replies.getByRole("heading", { name: "2 replies" })).toBeVisible()
  await expect(replies.getByRole("listitem")).toHaveCount(2)
  await expect(replies.getByRole("listitem").first()).toContainText("Sami Khan")
  await expect(replies.getByRole("listitem").last()).toContainText("Former member")

  const second = page.getByRole("article", { name: "Shuttles reordered" })
  await expect(second).not.toContainText("Latest")
  await expect(second.getByRole("region")).toHaveCount(0)

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0)
})

test("older notices load a page at a time, until there are none", async ({ page }) => {
  const asked = await open(page)
  // Answer the cookie banner first, as a member would: on a phone it floats
  // over the bottom of the page, where the button sits (room under it: P1-024).
  await answerCookieBanner(page)

  await page.getByRole("button", { name: "Older notices" }).click()
  await expect(page.getByRole("article", { name: "Welcome to the new season" })).toBeVisible()
  expect(await titles(page)).toEqual(["Court 3 is closed this Sunday", "Shuttles reordered", "Welcome to the new season"])
  await expect(page.getByRole("article", { name: "Welcome to the new season" })).toContainText("— Former member")
  await expect(page.getByRole("button", { name: "Older notices" })).toHaveCount(0)
  expect(asked).toEqual([null, "page-2"])
})

test("an empty board says so", async ({ page }) => {
  await open(page, { status: 200, body: { items: [], nextCursor: null } })
  await expect(page.getByText("No notices yet.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Older notices" })).toHaveCount(0)
})

test("the home page links to the notice board", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByRole("link", { name: "Notice board →" })).toHaveAttribute("href", "/announcements")
})

for (const [status, message] of [
  [401, "Sign in to read the club's notices."],
  [403, "You're not on this club's roster yet. Your club's admin adds you."],
  [404, "Notices aren't open at this address yet."],
  [500, "Couldn't reach the club right now."],
] as const) {
  test(`a ${status} from the API is explained`, async ({ page }) => {
    await open(page, { status, body: { status } })
    await expect(page.getByText(message)).toBeVisible()
  })
}

test.describe("feed helpers", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("posted times read as today, yesterday, a date, and a year only when it differs", () => {
    const NY = "America/New_York"
    const now = new Date("2026-11-22T20:00:00Z") // 3 PM in New York
    expect(formatPosted("2026-11-22T13:15:00Z", now, NY)).toBe("Today, 8:15 AM")
    expect(formatPosted("2026-11-22T03:00:00Z", now, NY)).toBe("Yesterday, 10:00 PM") // still Nov 21 in New York
    expect(formatPosted("2026-11-15T19:30:00Z", now, NY)).toBe("Sun, Nov 15, 2:30 PM")
    expect(formatPosted("2025-09-01T14:00:00Z", now, NY)).toBe("Mon, Sep 1, 2025, 10:00 AM")
  })

  test("the feed path carries the page size and the cursor only when there is one", () => {
    expect(feedPath(null)).toBe("/announcements?limit=10")
    expect(feedPath("ab+c/=")).toBe("/announcements?limit=10&cursor=ab%2Bc%2F%3D")
  })

  test("the shape check rejects what the API doesn't send", () => {
    expect(isAnnouncementPage(firstPage)).toBe(true)
    expect(isAnnouncementPage({ items: [], nextCursor: null })).toBe(true)
    expect(isAnnouncementPage({ items: [] })).toBe(false)
    expect(isAnnouncementPage([firstPage])).toBe(false)
    expect(isAnnouncementPage({ items: [{ id: "x", title: "t" }], nextCursor: null })).toBe(false)
  })

  test("reply counts", () => {
    expect(replyCount(1)).toBe("1 reply")
    expect(replyCount(3)).toBe("3 replies")
  })
})
