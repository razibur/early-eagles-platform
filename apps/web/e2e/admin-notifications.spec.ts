import { expect, test, type Page, type Route } from "@playwright/test"

import { devicesNote, groupNotifications, type NotificationRow } from "../components/admin/notifications-panel"

// P1-036.2 — on /admin, who gets the club's notifications, from
// GET /members/notifications (stubbed). Off first, like the roll call's
// "No answer yet"; iPhone members are told how to make notifications work.

const row = (id: string, displayName: string | null, devices: number): NotificationRow => ({ clerkUserId: id, displayName, imageUrl: null, devices })

// In the API's directory order: by name, unnamed last.
const club = [row("u1", "Abdul Karim", 2), row("u2", "Faisal Ahmed", 0), row("u3", "Rahim Uddin", 1), row("u4", "Sami Khan", 0), row("u5", null, 0)]

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, json: body, contentType: status < 400 ? "application/json" : "application/problem+json" })
}

async function open(page: Page, answer: { status: number; body: unknown } = { status: 200, body: club }) {
  let asked = 0
  await page.route("**/api/me", (route) => json(route, 200, { userId: "user_admin", sessionId: "s", organization: null, tenantRole: "tenant-admin" }))
  // The other panels get calm, empty answers.
  await page.route((url) => url.pathname === "/api/sessions", (route) => json(route, 200, []))
  await page.route("**/api/members/notifications", (route) => {
    asked++
    return json(route, answer.status, answer.body)
  })
  await page.goto("/admin")
  return { panel: page.getByRole("region", { name: "Notifications", exact: true }), asked: () => asked }
}

test("members with notifications off come first, with the count of each", async ({ page }) => {
  const { panel, asked } = await open(page)

  await expect(panel.locator("dt", { hasText: "On" }).locator("+ dd")).toHaveText("2")
  await expect(panel.locator("dt", { hasText: "Off" }).locator("+ dd")).toHaveText("3")

  await expect(panel.getByRole("region", { name: "Notifications off" }).getByRole("listitem")).toHaveText(["Faisal Ahmed", "Sami Khan", "Unnamed member"])
  await expect(panel.getByRole("region", { name: "Notifications on" }).getByRole("listitem")).toHaveText(["Abdul Karim· 2 devices", "Rahim Uddin"])
  await expect(panel.getByText("Won't see alerts. Worth a word.")).toBeVisible()

  const titles = await panel.getByRole("heading", { level: 3 }).allTextContents()
  expect(titles.map((t) => t.split("·")[0].trim())).toEqual(["Off", "On"])
  expect(asked()).toBe(1)
})

test("iPhone members are told how to make notifications work", async ({ page }) => {
  const { panel } = await open(page)
  await expect(panel.getByText("Notifications only work once the app is on the home screen: in Safari, tap Share, then Add to Home Screen, and open it from there.")).toBeVisible()
})

test("when nobody has them on yet, it says so", async ({ page }) => {
  const { panel } = await open(page, { status: 200, body: [row("u2", "Faisal Ahmed", 0), row("u4", "Sami Khan", 0)] })

  await expect(panel.getByText("Nobody has turned them on yet.")).toBeVisible()
  await expect(panel.locator("dt", { hasText: "On" }).locator("+ dd")).toHaveText("0")
  await expect(panel.getByRole("region", { name: "Notifications on" })).toHaveCount(0)
})

test("when everyone has them on there is nobody to help", async ({ page }) => {
  const { panel } = await open(page, { status: 200, body: [row("u1", "Abdul Karim", 1)] })

  await expect(panel.getByRole("region", { name: "Notifications on" })).toBeVisible()
  await expect(panel.getByRole("region", { name: "Notifications off" })).toHaveCount(0)
  await expect(panel.locator("dt", { hasText: "Off" }).locator("+ dd")).toHaveText("0")
})

test("an empty roster says so", async ({ page }) => {
  const { panel } = await open(page, { status: 200, body: [] })
  await expect(panel.getByText("No members on the roster yet.")).toBeVisible()
})

for (const { status, says } of [
  { status: 401, says: "Sign in as a club admin to use this page." },
  { status: 403, says: "This page is for the club's admins." },
  { status: 404, says: "The member list isn't open at this address yet." },
  { status: 500, says: "Couldn't reach the club right now." },
]) {
  test(`a ${status} from the API is explained in words`, async ({ page }) => {
    const { panel } = await open(page, { status, body: { status } })
    await expect(panel.getByText(says)).toBeVisible()
  })
}

test("an answer that isn't a list is an error in words, and the rest of the desk still works", async ({ page }) => {
  const { panel } = await open(page, { status: 200, body: { unexpected: true } })

  await expect(panel.getByText("Couldn't reach the club right now.")).toBeVisible()
  await expect(page.getByRole("region", { name: "Roll call" })).toBeVisible()
  await expect(page.getByRole("form", { name: "Post a session" })).toBeVisible()
})

test.describe("notification helpers", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("groupNotifications puts off before on and keeps the order", () => {
    const groups = groupNotifications(club)
    expect(groups.off.map((r) => r.clerkUserId)).toEqual(["u2", "u4", "u5"])
    expect(groups.on.map((r) => r.clerkUserId)).toEqual(["u1", "u3"])
  })

  test("devicesNote speaks up only past one device", () => {
    expect(devicesNote(0)).toBeNull()
    expect(devicesNote(1)).toBeNull()
    expect(devicesNote(3)).toBe("3 devices")
  })
})
