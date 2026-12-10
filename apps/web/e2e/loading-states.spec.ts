import { expect, test, type Page } from "@playwright/test"

import { quietHome } from "./support/quiet-home"

// P1-025.1 — on a slow network every card shows a placeholder that assistive
// tech announces ("Loading your dues"), and it goes once the answer arrives.
// Each endpoint is held open until the test lets it through.

type Held = { path: string; body: unknown }

/** Holds the given endpoints until `release()`; anything else gets quietHome's calm answers. */
async function hold(page: Page, held: Held[]) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  await quietHome(page)
  for (const { path, body } of held) {
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        await gate
        await route.fulfill({ status: 200, json: body })
      },
    )
  }
  return release
}

const me = { userId: "u1", sessionId: "s", organization: null, tenantRole: "tenant-admin" }
const status = (page: Page, label: string) => page.getByRole("status").filter({ hasText: label })

for (const { page: path, held, labels } of [
  {
    page: "/",
    held: [
      { path: "/api/sessions", body: [] },
      { path: "/api/me/dues", body: { sessions: [], totalCents: 0 } },
      { path: "/api/leaderboard", body: [] },
      { path: "/api/announcements", body: { items: [], nextCursor: null } },
      { path: "/api/me", body: me },
    ],
    labels: ["Loading this Sunday", "Loading your dues", "Loading your year", "Loading the latest notice"],
  },
  { page: "/roster", held: [{ path: "/api/leaderboard", body: [] }, { path: "/api/me", body: me }, { path: "/api/members", body: [] }], labels: ["Loading the roster"] },
  { page: "/announcements", held: [{ path: "/api/announcements", body: { items: [], nextCursor: null } }, { path: "/api/me", body: me }], labels: ["Loading notices"] },
  { page: "/account", held: [{ path: "/api/me", body: me }, { path: "/api/whoami", body: { tenantId: "t", slug: "early-eagles" } }, { path: "/api/members", body: [] }], labels: ["Loading your profile", "Loading"] },
  { page: "/admin", held: [{ path: "/api/me", body: me }], labels: ["Checking your role"] },
]) {
  test(`${path}: placeholders are announced while loading, then give way`, async ({ page }) => {
    const release = await hold(page, held)
    await page.goto(path)

    for (const label of labels) await expect(status(page, label).first()).toBeAttached()
    // The grey shapes are for the eye only.
    for (const block of await page.locator("[data-skeleton-block]").all()) {
      await expect(block.locator("xpath=ancestor::*[@aria-hidden='true']")).not.toHaveCount(0)
    }

    release()
    for (const label of labels) await expect(status(page, label)).toHaveCount(0)
  })
}

test("the placeholders hold still when the device asks for reduced motion", async ({ page }) => {
  await hold(page, [{ path: "/api/leaderboard", body: [] }])

  await page.goto("/roster")
  const block = page.locator("[data-skeleton-block]").first()
  await expect(block).toBeAttached()
  expect(await block.evaluate((el) => getComputedStyle(el).animationName)).not.toBe("none")

  await page.emulateMedia({ reducedMotion: "reduce" })
  await expect.poll(() => block.evaluate((el) => getComputedStyle(el).animationName)).toBe("none")
})
