import { expect, test, type Page } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { ApiError } from "../lib/api/client"
import { postProblem, type Announcement } from "../lib/announcements/feed"

// P1-033.2 — the notice composer on /admin. /me, POST /announcements and
// GET /announcements are stubbed; the stub keeps what was posted, so the
// board shows it as the API would. The other /admin panels hit the echo API
// and show their own errors, which these tests ignore.

async function open(page: Page, { role = "tenant-admin", postStatus = 201 }: { role?: string; postStatus?: number } = {}) {
  const posted: { title: string; body: string }[] = []
  await page.route("**/api/me", (route) => route.fulfill({ json: { userId: "admin", sessionId: "s", organization: null, tenantRole: role } }))
  await page.route(
    (url) => url.pathname === "/api/announcements",
    (route) => {
      if (route.request().method() === "POST") {
        if (postStatus >= 400) return route.fulfill({ status: postStatus, json: { status: postStatus }, contentType: "application/problem+json" })
        posted.push(route.request().postDataJSON())
        return route.fulfill({ status: 201, json: { id: `n${posted.length}` } })
      }
      const items: Announcement[] = posted.map((p, i) => ({
        id: `n${i + 1}`,
        ...p,
        authorClerkUserId: "admin",
        authorName: "Rahim Uddin",
        createdAt: "2026-11-27T14:00:00Z",
        comments: [],
      }))
      return route.fulfill({ json: { items: items.reverse(), nextCursor: null } })
    },
  )
  await page.goto("/admin")
  await answerCookieBanner(page)
  return { posted, form: page.getByRole("form", { name: "Post a notice" }) }
}

test("an admin posts a notice, trimmed, and it leads the board", async ({ page }) => {
  const { posted, form } = await open(page)

  await form.getByLabel("Title").fill("  Court 3 is closed this Sunday ")
  await form.getByLabel("Message").fill("  Use courts 1 and 2.\nBring water.  ")
  await form.getByRole("button", { name: "Post notice" }).click()

  await expect(form.getByRole("status")).toHaveText("Posted “Court 3 is closed this Sunday”.")
  expect(posted).toEqual([{ title: "Court 3 is closed this Sunday", body: "Use courts 1 and 2.\nBring water." }])
  await expect(form.getByLabel("Title")).toHaveValue("")
  await expect(form.getByLabel("Message")).toHaveValue("")

  await page.getByRole("link", { name: "notice board" }).click()
  await expect(page).toHaveURL(/\/announcements$/)
  await expect(page.getByRole("article", { name: "Court 3 is closed this Sunday" })).toContainText("Latest")
})

test("a notice without a title or message isn't sent", async ({ page }) => {
  const { posted, form } = await open(page)

  await form.getByLabel("Title").fill("Only a title")
  await form.getByLabel("Message").fill("   ")
  await form.getByRole("button", { name: "Post notice" }).click()

  await expect(form.getByRole("status")).toHaveText("Give the notice a title and a message.")
  expect(posted).toEqual([])
})

test("a refused notice keeps what was typed and says why", async ({ page }) => {
  const { form } = await open(page, { postStatus: 400 })

  await form.getByLabel("Title").fill("Shuttles")
  await form.getByLabel("Message").fill("Reordered.")
  await form.getByRole("button", { name: "Post notice" }).click()

  await expect(form.getByRole("status")).toHaveText("A notice needs a title (up to 200 characters) and a message (up to 5,000).")
  await expect(form.getByLabel("Title")).toHaveValue("Shuttles")
  await expect(form.getByLabel("Message")).toHaveValue("Reordered.")
})

test("a member doesn't get the composer", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { userId: "u1", sessionId: "s", organization: null, tenantRole: "member" } }))
  await page.goto("/admin")
  await expect(page.getByText("This page is for the club's admins.")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Post a notice" })).toHaveCount(0)
})

test.describe("post problems", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("each refusal reads as something an admin can act on", () => {
    expect(postProblem(new ApiError(401, null))).toBe("Sign in again to post.")
    expect(postProblem(new ApiError(403, null))).toBe("Only the club's admins can post notices.")
    expect(postProblem(new ApiError(404, null))).toBe("Notices aren't open at this address yet.")
    expect(postProblem(new ApiError(500, null))).toBe("Couldn't post the notice. Try again.")
  })
})
