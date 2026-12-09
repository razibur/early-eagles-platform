import { expect, test, type Page } from "@playwright/test"

import { initials } from "../lib/people/initials"
import { profileOf } from "../lib/roster/members"

// P1-021 — your name and photo on /account, as the club holds them
// (GET /members). /me, /whoami and /members are stubbed. Clerk is off in
// these runs, so the edit button (Clerk's profile window) is absent and the
// card says so; the button itself is checked by hand with Clerk on.

type Stub = { status: number; body: unknown }
const ok = (body: unknown): Stub => ({ status: 200, body })

const fulfil = (stub: Stub) => ({ status: stub.status, json: stub.body, contentType: stub.status < 400 ? "application/json" : "application/problem+json" })

const directory = [
  { clerkUserId: "user_me", displayName: "Sami Khan", imageUrl: null, role: "Member" },
  { clerkUserId: "user_admin", displayName: "Rahim Uddin", imageUrl: "/icon.svg", role: "TenantAdmin" },
  { clerkUserId: "user_unnamed", displayName: null, imageUrl: null, role: "Member" },
]

async function open(page: Page, userId = "user_me", members: Stub = ok(directory), me: Stub = ok({ userId, sessionId: "s", organization: null, tenantRole: "member" })) {
  const seen: string[] = []
  await page.route("**/api/me", (route) => route.fulfill(fulfil(me)))
  await page.route("**/api/whoami", (route) => route.fulfill(fulfil(ok({ tenantId: "t", slug: "early-eagles" }))))
  await page.route(
    (url) => url.pathname === "/api/members",
    (route) => {
      seen.push("members")
      return route.fulfill(fulfil(members))
    },
  )
  await page.goto("/account")
  return { card: page.getByRole("region", { name: "Your profile" }), seen }
}

test("your name, with initials when there's no photo", async ({ page }) => {
  const { card } = await open(page)

  await expect(card.getByText("On the roster as")).toBeVisible()
  await expect(card.getByText("Sami Khan", { exact: true })).toBeVisible()
  await expect(card.getByText("SK", { exact: true })).toBeVisible()
  await expect(card.getByRole("img")).toHaveCount(0)
  await expect(card.getByText("Editing isn't available in this build.")).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0)
})

test("your photo when the club has one", async ({ page }) => {
  const { card } = await open(page, "user_admin")

  await expect(card.getByText("Rahim Uddin", { exact: true })).toBeVisible()
  await expect(card.getByRole("img", { name: "Your photo" })).toHaveAttribute("src", "/icon.svg")
})

test("a member with no name is shown as unnamed", async ({ page }) => {
  const { card } = await open(page, "user_unnamed")

  await expect(card.getByText("Unnamed member")).toBeVisible()
  await expect(card.getByText("?", { exact: true })).toBeVisible()
})

test("not on the roster, or the roster closed: the card says where your name will show", async ({ page }) => {
  for (const [userId, members] of [
    ["user_stranger", ok(directory)],
    ["user_me", { status: 404, body: { status: 404 } }],
  ] as const) {
    const { card } = await open(page, userId, members)
    await expect(card.getByText("Your name and photo show here once you're on this club's roster.")).toBeVisible()
    await page.unrouteAll()
  }
})

test("signed out: no card and no directory request, the panel explains", async ({ page }) => {
  const { card, seen } = await open(page, "user_me", ok(directory), { status: 401, body: { status: 401 } })

  await expect(page.getByText("Not signed in.")).toBeVisible()
  await expect(card).toHaveCount(0)
  expect(seen).toEqual([])
})

test.describe("profile helpers", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  test("profileOf finds your entry and nothing else", () => {
    expect(profileOf(directory, "user_admin")).toEqual({ displayName: "Rahim Uddin", imageUrl: "/icon.svg", isAdmin: true })
    expect(profileOf(directory, "user_me")?.isAdmin).toBe(false)
    expect(profileOf(directory, "user_stranger")).toBeNull()
    expect(profileOf({ status: 404 }, "user_me")).toBeNull()
  })

  test("initials take the first and last word", () => {
    expect(initials("Sami Khan")).toBe("SK")
    expect(initials("Md Abdul  Karim")).toBe("MK")
    expect(initials("rahim")).toBe("RA")
  })
})
