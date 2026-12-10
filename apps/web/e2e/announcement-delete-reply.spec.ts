import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { ApiError } from "../lib/api/client"
import { canDeleteReply, deleteProblem, type Announcement } from "../lib/announcements/feed"

// P1-020.3 — deleting a reply: your own as a member, any as an admin. /me,
// GET /announcements and DELETE …/comments/{id} are stubbed; the stub drops
// the reply from what the next GET returns, as the API would.

const reply = (id: string, authorClerkUserId: string, authorName: string, body: string) => ({ id, authorClerkUserId, authorName, body, createdAt: "2026-11-22T15:00:00Z" })

const notice = (): Announcement => ({
  id: "a1",
  title: "Court 3 is closed this Sunday",
  body: "Use courts 1 and 2.",
  authorClerkUserId: "admin",
  authorName: "Rahim Uddin",
  createdAt: "2026-11-21T14:00:00Z",
  comments: [reply("c1", "me", "Sami Khan", "My own reply"), reply("c2", "other", "Abdul Karim", "Someone else's reply")],
})

async function open(page: Page, role: "member" | "tenant-admin", deleteStatus = 204) {
  const deleted: string[] = []
  await page.route("**/api/me", (route) => route.fulfill({ json: { userId: "me", sessionId: "s", organization: null, tenantRole: role } }))
  await page.route(
    (url) => url.pathname === "/api/announcements",
    (route) => {
      const item = notice()
      item.comments = item.comments.filter((c) => !deleted.includes(c.id))
      return route.fulfill({ json: { items: [item], nextCursor: null } })
    },
  )
  await page.route(
    (url) => url.pathname.startsWith("/api/announcements/a1/comments/"),
    (route) => {
      if (route.request().method() !== "DELETE") return route.fallback()
      if (deleteStatus >= 400) return route.fulfill({ status: deleteStatus, json: { status: deleteStatus }, contentType: "application/problem+json" })
      deleted.push(new URL(route.request().url()).pathname.split("/").pop()!)
      return route.fulfill({ status: 204 })
    },
  )
  await page.goto("/announcements")
  await answerCookieBanner(page)
  const replies = page.getByRole("region", { name: "Replies to Court 3 is closed this Sunday" })
  await expect(replies.getByRole("listitem")).toHaveCount(2)
  return { deleted, replies }
}

test("a member can delete only their own reply, after confirming", async ({ page }) => {
  const { deleted, replies } = await open(page, "member")

  await expect(replies.getByRole("button", { name: "Delete reply from Abdul Karim" })).toHaveCount(0)
  await replies.getByRole("button", { name: "Delete reply from Sami Khan" }).click()
  await expect(replies.getByText("Delete this reply?")).toBeVisible()
  expect(deleted).toEqual([])

  await replies.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(replies.getByRole("listitem")).toHaveCount(1)
  await expect(replies).toContainText("Someone else's reply")
  await expect(replies.getByRole("heading", { name: "1 reply" })).toBeVisible()
  expect(deleted).toEqual(["c1"])
})

test("keep backs out without deleting", async ({ page }) => {
  const { deleted, replies } = await open(page, "member")

  await replies.getByRole("button", { name: "Delete reply from Sami Khan" }).click()
  await replies.getByRole("button", { name: "Keep" }).click()

  await expect(replies.getByRole("button", { name: "Delete reply from Sami Khan" })).toBeVisible()
  await expect(replies.getByRole("listitem")).toHaveCount(2)
  expect(deleted).toEqual([])
})

test("an admin can delete anyone's reply", async ({ page }) => {
  const { deleted, replies } = await open(page, "tenant-admin")

  await expect(replies.getByRole("button", { name: "Delete reply from Sami Khan" })).toBeVisible()
  await replies.getByRole("button", { name: "Delete reply from Abdul Karim" }).click()
  await replies.getByRole("button", { name: "Delete", exact: true }).click()

  await expect(replies.getByRole("listitem")).toHaveCount(1)
  await expect(replies).toContainText("My own reply")
  expect(deleted).toEqual(["c2"])
})

test("a refused delete says why and keeps the reply", async ({ page }) => {
  const { replies } = await open(page, "member", 403)

  await replies.getByRole("button", { name: "Delete reply from Sami Khan" }).click()
  await replies.getByRole("button", { name: "Delete", exact: true }).click()

  await expect(replies.getByRole("alert")).toHaveText("Only the author or an admin can delete this reply.")
  await expect(replies.getByRole("listitem")).toHaveCount(2)
})

test.describe("delete rules", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("the author or an admin, nobody else, and nobody before /me answers", () => {
    const mine = { authorClerkUserId: "me" }
    const theirs = { authorClerkUserId: "other" }
    expect(canDeleteReply({ userId: "me", tenantRole: "member" }, mine)).toBe(true)
    expect(canDeleteReply({ userId: "me", tenantRole: "member" }, theirs)).toBe(false)
    expect(canDeleteReply({ userId: "me", tenantRole: "tenant-admin" }, theirs)).toBe(true)
    expect(canDeleteReply({ userId: "me", tenantRole: null }, theirs)).toBe(false)
    expect(canDeleteReply(undefined, mine)).toBe(false)
  })

  test("refusals", () => {
    expect(deleteProblem(new ApiError(401, null))).toBe("Sign in again to delete.")
    expect(deleteProblem(new ApiError(404, null))).toBe("That reply is already gone.")
    expect(deleteProblem(new ApiError(500, null))).toBe("Couldn't delete the reply. Try again.")
  })
})
