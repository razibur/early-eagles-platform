import { expect, test, type Page } from "@playwright/test"

// P1-025.3 — a brand-new club: every endpoint answers, but with nothing in it.
// Every page that lists something says so in words, with no blank card and no
// error text. Each list's own spec covers its empty state too; this is the
// page-by-page sweep, so a new card that forgets its empty state shows up here.

const me = { userId: "user_new", sessionId: "s", organization: null, tenantRole: "tenant-admin" }

async function newClub(page: Page) {
  const empty: Record<string, unknown> = {
    "/api/me": me,
    "/api/sessions": [],
    "/api/me/dues": { sessions: [], totalCents: 0 },
    "/api/leaderboard": [],
    "/api/announcements": { items: [], nextCursor: null },
    "/api/members": [],
    "/api/members/notifications": [],
    "/api/whoami": { tenantId: "t", slug: "early-eagles" },
  }
  const unexpected: string[] = []
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname
    if (path in empty) return route.fulfill({ status: 200, json: empty[path] })
    unexpected.push(path)
    return route.fulfill({ status: 404, json: { status: 404 } })
  })
  return unexpected
}

const problems = /Couldn't reach|isn't open|aren't open|Unexpected/

for (const { path, says } of [
  {
    path: "/",
    says: [
      "Nothing scheduled for this week or next.",
      "All square",
      "You're not on this year's standings yet.",
      "No notices yet. When an admin posts one, it shows up here.",
    ],
  },
  { path: "/roster", says: ["No members on the roster yet."] },
  { path: "/announcements", says: ["No notices yet. When an admin posts one, it shows up here."] },
  {
    path: "/admin",
    says: ["No session on the board this week or next.", "No paid sessions last week, this week or next.", "No members on the roster yet."],
  },
]) {
  test(`${path} on a brand-new club says it's empty, in words`, async ({ page }) => {
    const unexpected = await newClub(page)
    await page.goto(path)

    for (const text of says) await expect(page.getByText(text).first()).toBeVisible()
    await expect(page.getByRole("status").filter({ hasText: /^(Loading|Checking)/ })).toHaveCount(0)
    await expect(page.locator("main")).not.toContainText(problems)
    expect(unexpected, "every request this page made was answered").toEqual([])
  })
}
