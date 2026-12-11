import { expect, test, type Page } from "@playwright/test"

import { quietHome } from "./support/quiet-home"

// P1-025.1 — on a slow network every card shows a placeholder that assistive
// tech announces ("Loading your dues"), and it goes once the answer arrives.
// Each endpoint is held open until the test lets it through.

type Held = { path: string; body: unknown }

/** Holds the given endpoints until `release()`; anything else gets quietHome's calm answers unless `quiet` is false. */
async function hold(page: Page, held: Held[], quiet = true) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  if (quiet) await quietHome(page)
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

// P1-025.2 — the big lists' placeholders are drawn in the list's own frame, so
// the answer lands where the placeholder was: same top edge, same width.

const NOW = new Date(2026, 10, 25, 10, 0)
const SESSION = "5e550000-0000-0000-0000-000000000029"
const session = { id: SESSION, date: "2026-11-29", startTime: "07:00:00", venue: "Eastside Rec Center", feeCents: 1500, status: "Scheduled" }
const standing = (n: number) => ({ clerkUserId: `u${n}`, displayName: `Member ${n}`, imageUrl: null, sessionsAttended: 30 - n, timesPaid: 28 - n, lastPlayed: "2026-11-22" })
const notice = (n: number) => ({ id: `n${n}`, title: `Notice ${n}`, body: "Courts 3 and 4 this week.", authorClerkUserId: "admin", authorName: "Rahim Uddin", createdAt: "2026-11-20T15:00:00Z", comments: [] })
const rsvp = (n: number, response: string | null) => ({ clerkUserId: `u${n}`, displayName: `Member ${n}`, imageUrl: null, response })
const due = (n: number, status: string | null) => ({ clerkUserId: `u${n}`, displayName: `Member ${n}`, amountCents: 1500, status, senderName: status ? "M" : null, reference: status ? "ZL-1" : null, rejectionReason: null })

/** Admin page stubs: the session this week, with the roll call, dues and notifications answered unless held. */
async function adminDesk(page: Page) {
  const ok = (body: unknown) => ({ status: 200, json: body })
  await page.clock.setFixedTime(NOW)
  await page.route((url) => url.pathname === "/api/me", (route) => route.fulfill(ok(me)))
  await page.route(
    (url) => url.pathname === "/api/sessions",
    (route) => route.fulfill(ok(new URL(route.request().url()).searchParams.get("week") === "2026-W48" ? [session] : [])),
  )
  await page.route((url) => url.pathname === `/api/sessions/${SESSION}/rsvps`, (route) => route.fulfill(ok([rsvp(1, "Yes"), rsvp(2, null), rsvp(3, "No")])))
  await page.route((url) => url.pathname === `/api/sessions/${SESSION}/payments`, (route) => route.fulfill(ok([due(1, "Reported"), due(2, null)])))
  await page.route((url) => url.pathname === "/api/members/notifications", (route) => route.fulfill(ok(notified)))
}

const notified = [1, 2, 3].map((n) => ({ clerkUserId: `u${n}`, displayName: `Member ${n}`, imageUrl: null, devices: n === 1 ? 1 : 0 }))

async function expectSamePlace(placeholder: import("@playwright/test").Locator, landed: import("@playwright/test").Locator, release: () => void) {
  await expect(placeholder).toBeVisible()
  const before = (await placeholder.boundingBox())!
  release()
  await expect(landed).toBeVisible()
  await expect(placeholder).toHaveCount(0)
  const after = (await landed.boundingBox())!
  expect(Math.abs(after.y - before.y), "top edge moved").toBeLessThanOrEqual(1)
  expect(Math.abs(after.x - before.x), "left edge moved").toBeLessThanOrEqual(1)
  expect(Math.abs(after.width - before.width), "width changed").toBeLessThanOrEqual(1)
}

test("the roster's placeholder holds the table's place", async ({ page }) => {
  const release = await hold(page, [{ path: "/api/leaderboard", body: [1, 2, 3, 4, 5].map(standing) }])
  await page.goto("/roster")
  const placeholder = status(page, "Loading the roster")
  await expect(placeholder.locator("[data-skeleton-block]")).not.toHaveCount(1)
  await expectSamePlace(placeholder, page.getByRole("table"), release)
})

test("the notice board's placeholder holds the feed's place", async ({ page }) => {
  const release = await hold(page, [{ path: "/api/announcements", body: { items: [1, 2].map(notice), nextCursor: null } }])
  await page.goto("/announcements")
  const placeholder = status(page, "Loading notices")
  await expect(placeholder.locator("[data-skeleton-block]")).not.toHaveCount(1)
  await expectSamePlace(placeholder, page.getByRole("list", { name: "Club notices" }), release)
})

test("the roll call's placeholder holds the ledger's place", async ({ page }) => {
  await adminDesk(page)
  const release = await hold(page, [{ path: `/api/sessions/${SESSION}/rsvps`, body: [rsvp(1, "Yes"), rsvp(2, null), rsvp(3, "No")] }], false)
  await page.goto("/admin")
  const region = page.getByRole("region", { name: "Roll call" })
  await expectSamePlace(status(page, "Loading the roll call"), region.locator("dl"), release)
})

test("the dues desk's placeholder holds the ledger's place, under its heading", async ({ page }) => {
  await adminDesk(page)
  const release = await hold(page, [{ path: `/api/sessions/${SESSION}/payments`, body: [due(1, "Reported"), due(2, null)] }], false)
  await page.goto("/admin")
  // Wait for the roll call above to settle, so only the dues desk is in motion.
  await expect(page.getByRole("region", { name: "Roll call" }).locator("dl")).toBeVisible()
  const desk = page.getByRole("region", { name: "Dues desk" })
  await expect(desk.getByRole("heading", { name: "Dues desk" })).toBeVisible()
  await expectSamePlace(status(page, "Loading payments"), desk.locator("dl").first(), release)
})

test("the notifications placeholder holds the ledger's place", async ({ page }) => {
  await adminDesk(page)
  const release = await hold(page, [{ path: "/api/members/notifications", body: notified }], false)
  await page.goto("/admin")
  // Wait for the ledgers above to settle, so only this panel is in motion.
  await expect(page.getByRole("region", { name: "Dues desk" }).locator("dl").first()).toBeVisible()
  const panel = page.getByRole("region", { name: "Notifications", exact: true })
  await expectSamePlace(status(page, "Loading notifications"), panel.locator("dl"), release)
})

test("the dues desk keeps its heading while the sessions load", async ({ page }) => {
  await adminDesk(page)
  const release = await hold(page, [{ path: "/api/sessions", body: [] }], false)
  await page.goto("/admin")
  await expect(page.getByRole("region", { name: "Dues desk" }).getByRole("heading", { name: "Dues desk" })).toBeVisible()
  await expect(status(page, "Loading payments")).toBeVisible()
  release()
})
