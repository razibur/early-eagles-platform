import { expect, test } from "@playwright/test"

import { authMode } from "../lib/auth/config"
import { readTestToken, TEST_TOKEN_STORAGE_KEY } from "../lib/auth/test-token"

// P1-029.2 — a test build's API client sends the session token the test put
// in localStorage, so the full-stack journey can sign in as the member or the
// admin without Clerk. The Playwright build runs in this mode; with no token
// stored it sends none, as the anonymous client did.
test.describe("test token mode", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "not about the viewport; run once")
  })

  test("EE_TEST_TOKENS=1 beside EE_AUTH_DISABLED=1 selects it", () => {
    expect(authMode({ EE_AUTH_DISABLED: "1", EE_TEST_TOKENS: "1" })).toBe("test-tokens")
  })

  test("without EE_AUTH_DISABLED=1 it refuses to run, even with a Clerk key", () => {
    expect(() => authMode({ EE_TEST_TOKENS: "1" })).toThrow(/EE_AUTH_DISABLED=1/)
    const key = `pk_test_${btoa("example.clerk.accounts.dev$")}`
    expect(() => authMode({ EE_TEST_TOKENS: "1", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: key })).toThrow(/EE_AUTH_DISABLED=1/)
  })

  test("only the exact value 1 turns it on", () => {
    for (const value of ["", "0", "true", " 1"]) {
      expect(authMode({ EE_AUTH_DISABLED: "1", EE_TEST_TOKENS: value })).toBe("disabled")
    }
  })

  test("readTestToken trims, treats blank as none, and survives blocked storage", () => {
    const store = (value: string | null) => ({ getItem: (key: string) => (key === TEST_TOKEN_STORAGE_KEY ? value : null) })
    expect(readTestToken(store("  a.b.c  "))).toBe("a.b.c")
    expect(readTestToken(store("   "))).toBeNull()
    expect(readTestToken(store(null))).toBeNull()
    expect(readTestToken(null)).toBeNull()
    expect(readTestToken({ getItem: () => { throw new Error("SecurityError") } })).toBeNull()
  })

  test("a stored token goes to /api/* as a bearer", async ({ page }) => {
    await page.addInitScript(([key, token]) => window.localStorage.setItem(key, token), [TEST_TOKEN_STORAGE_KEY, "journey.member.token"])
    const call = page.waitForRequest((request) => new URL(request.url()).pathname.startsWith("/api/"))

    await page.goto("/")

    expect((await call).headers().authorization).toBe("Bearer journey.member.token")
  })

  test("a test can switch users between pages", async ({ page }) => {
    // Set once only: an init script runs again on every navigation.
    await page.addInitScript(
      ([key, token]) => {
        if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, token)
      },
      [TEST_TOKEN_STORAGE_KEY, "first.token"],
    )
    const first = page.waitForRequest((request) => new URL(request.url()).pathname.startsWith("/api/"))
    await page.goto("/")
    expect((await first).headers().authorization).toBe("Bearer first.token")

    await page.evaluate(([key]) => window.localStorage.setItem(key, "second.token"), [TEST_TOKEN_STORAGE_KEY])
    const second = page.waitForRequest(
      (request) => new URL(request.url()).pathname.startsWith("/api/") && request.headers().authorization === "Bearer second.token",
    )
    await page.goto("/roster")
    await second
  })

  test("with nothing stored no Authorization header is sent", async ({ page }) => {
    const call = page.waitForRequest((request) => new URL(request.url()).pathname.startsWith("/api/"))

    await page.goto("/")

    expect((await call).headers().authorization).toBeUndefined()
  })
})
