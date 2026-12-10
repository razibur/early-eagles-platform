import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { ApiError } from "../lib/api/client"
import { replyProblem, type Announcement, type AnnouncementPage } from "../lib/announcements/feed"

// P1-020.2 — replying to a notice from the board. GET /announcements and
// POST /announcements/{id}/comments are stubbed; the stub adds the reply to
// what the next GET returns, as the API would.

const lead: Announcement = {
  id: "a1",
  title: "Court 3 is closed this Sunday",
  body: "Use courts 1 and 2.",
  authorClerkUserId: "admin",
  authorName: "Rahim Uddin",
  createdAt: "2026-11-21T14:00:00Z",
  comments: [],
}

async function open(page: Page, replyStatus = 201) {
  const sent: unknown[] = []
  let reads = 0
  const board = (): AnnouncementPage => ({
    items: [{ ...lead, comments: sent.map((b, i) => ({ id: `c${i}`, authorClerkUserId: "me", authorName: "Sami Khan", body: (b as { body: string }).body, createdAt: "2026-11-22T15:00:00Z" })) }],
    nextCursor: null,
  })
  await page.route(
    (url) => url.pathname === "/api/announcements",
    (route) => {
      reads++
      return route.fulfill({ json: board() })
    },
  )
  await page.route(
    (url) => url.pathname === "/api/announcements/a1/comments",
    (route) => {
      if (replyStatus >= 400) return route.fulfill({ status: replyStatus, json: { status: replyStatus }, contentType: "application/problem+json" })
      sent.push(route.request().postDataJSON())
      return route.fulfill({ status: 201, json: { id: "new" } })
    },
  )
  await page.goto("/announcements")
  await answerCookieBanner(page)
  await expect(page.getByRole("article", { name: lead.title })).toBeVisible()
  return { sent, reads: () => reads, notice: page.getByRole("article", { name: lead.title }) }
}

test("a reply is sent trimmed, and the board shows it", async ({ page }) => {
  const { sent, reads, notice } = await open(page)
  const before = reads()

  await notice.getByRole("button", { name: `Reply to ${lead.title}` }).click()
  const form = notice.getByRole("form", { name: `Reply to ${lead.title}` })
  await expect(form.getByLabel("Your reply")).toBeFocused()
  await form.getByLabel("Your reply").fill("  I'll bring extra shuttles.\nSee you there  ")
  await form.getByRole("button", { name: "Send reply" }).click()

  await expect(notice.getByRole("region", { name: `Replies to ${lead.title}` })).toContainText("I'll bring extra shuttles.")
  expect(sent).toEqual([{ body: "I'll bring extra shuttles.\nSee you there" }])
  expect(reads()).toBeGreaterThan(before)
  await expect(form).toHaveCount(0)
  await expect(notice.getByRole("heading", { name: "1 reply" })).toBeVisible()
})

test("a blank reply isn't sent", async ({ page }) => {
  const { sent, notice } = await open(page)

  await notice.getByRole("button", { name: `Reply to ${lead.title}` }).click()
  const form = notice.getByRole("form", { name: `Reply to ${lead.title}` })
  await form.getByLabel("Your reply").fill("   ")
  await form.getByRole("button", { name: "Send reply" }).click()

  await expect(form.getByRole("status")).toHaveText("Write something first.")
  expect(sent).toEqual([])
})

test("cancel closes the form without sending", async ({ page }) => {
  const { sent, notice } = await open(page)

  await notice.getByRole("button", { name: `Reply to ${lead.title}` }).click()
  await notice.getByLabel("Your reply").fill("Never mind")
  await notice.getByRole("button", { name: "Cancel" }).click()

  await expect(notice.getByRole("form")).toHaveCount(0)
  await expect(notice.getByRole("button", { name: `Reply to ${lead.title}` })).toBeVisible()
  expect(sent).toEqual([])
})

test("a refused reply keeps the form open with the reason", async ({ page }) => {
  const { notice } = await open(page, 404)

  await notice.getByRole("button", { name: `Reply to ${lead.title}` }).click()
  const form = notice.getByRole("form", { name: `Reply to ${lead.title}` })
  await form.getByLabel("Your reply").fill("Hello")
  await form.getByRole("button", { name: "Send reply" }).click()

  await expect(form.getByRole("status")).toHaveText("That notice is gone. The board has been refreshed.")
  await expect(form.getByLabel("Your reply")).toHaveValue("Hello")
})

test.describe("reply problems", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("each refusal reads as something a member can act on", () => {
    expect(replyProblem(new ApiError(400, null))).toBe("Replies can't be blank or longer than 2,000 characters.")
    expect(replyProblem(new ApiError(401, null))).toBe("Sign in again to reply.")
    expect(replyProblem(new ApiError(403, null))).toBe("Only the club's members can reply.")
    expect(replyProblem(new ApiError(404, null))).toBe("That notice is gone. The board has been refreshed.")
    expect(replyProblem(new ApiError(500, null))).toBe("Couldn't send your reply. Try again.")
    expect(replyProblem(new TypeError("offline"))).toBe("Couldn't send your reply. Try again.")
  })
})
