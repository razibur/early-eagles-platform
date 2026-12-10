import type { Page } from "@playwright/test"

// The member home (/) has several cards, each with its own endpoint and its
// own spec. A spec about one card calls quietHome first so the others get
// calm answers: an unstubbed request fails, and the other cards' error text
// ("Couldn't reach the club right now.") would match the card under test.
// Playwright tries the most recently added route first, so a spec's own
// stubs, added after this, win.
export async function quietHome(page: Page) {
  const ok = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) })
  await page.route((url) => url.pathname === "/api/sessions", (route) => route.fulfill(ok([])))
  await page.route((url) => url.pathname === "/api/announcements", (route) => route.fulfill(ok({ items: [], nextCursor: null })))
  await page.route((url) => url.pathname === "/api/leaderboard", (route) => route.fulfill(ok([])))
  await page.route((url) => url.pathname === "/api/me/dues", (route) => route.fulfill(ok({ sessions: [], totalCents: 0 })))
}
