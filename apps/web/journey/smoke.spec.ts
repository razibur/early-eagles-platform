import { generateKeyPairSync, sign } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"

import { JOURNEY_ISSUER, JOURNEY_KEY_ID, JOURNEY_ORIGIN, JOURNEY_VENUE } from "./fixtures/journey-settings"
import { journeyToken, signInAs } from "./fixtures/tokens"

// P1-029.4 — the journey's stack is up and wired: the browser's /api/* calls
// reach the real API through the web app, the API resolves the seeded club
// from the subdomain, trusts this run's key and nothing else, and the member's
// home page shows the session the seed made.
test.describe("journey stack", () => {
  // /api/me from the club's page, as the app calls it. From the browser, not
  // Playwright's request client: Node on Windows can't resolve *.localhost.
  async function me(page: Page, token?: string): Promise<{ status: number; body: unknown }> {
    if (page.url() === "about:blank") await page.goto("/sign-in")
    return page.evaluate(async (bearer) => {
      const response = await fetch("/api/me", { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} })
      return { status: response.status, body: response.ok ? await response.json() : null }
    }, token)
  }

  test("the member and the admin get their roles in the seeded club", async ({ page }) => {
    expect(await me(page, journeyToken("member"))).toMatchObject({
      status: 200,
      body: { userId: "user_journey_member", tenantRole: "member" },
    })
    expect(await me(page, journeyToken("admin"))).toMatchObject({
      status: 200,
      body: { userId: "user_journey_admin", tenantRole: "tenant-admin" },
    })
  })

  test("no token, or one this run didn't sign, is refused", async ({ page }) => {
    expect((await me(page)).status).toBe(401)

    // Same claims and key id, another key: the API must check the signature.
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
    const [header, payload] = journeyToken("member").split(".")
    const forged = `${header}.${payload}.${sign("sha256", Buffer.from(`${header}.${payload}`), privateKey).toString("base64url")}`
    expect((await me(page, forged)).status).toBe(401)
  })

  test("the member's home page shows the session the seed made", async ({ page }) => {
    await signInAs(page, "member")

    await page.goto("/")

    await expect(page.getByText(JOURNEY_VENUE).first()).toBeVisible()
  })

  test("sign-up's subdomain check reaches the database through the web app (P2-010.4)", async ({ page }) => {
    await page.goto("/sign-in")
    const check = (slug: string) =>
      page.evaluate(async (s) => (await fetch(`/api/slugs/${encodeURIComponent(s)}`)).json(), slug)

    expect(await check("journey")).toEqual({ slug: "journey", status: "Taken", suggestion: "journey-2" })
    expect(await check("Journey Club!")).toEqual({ slug: "Journey Club!", status: "Invalid", suggestion: "journey-club" })
  })

  test("the settings the specs sign with match what the API was given", () => {
    const payload = JSON.parse(Buffer.from(journeyToken("member").split(".")[1], "base64url").toString())
    const header = JSON.parse(Buffer.from(journeyToken("member").split(".")[0], "base64url").toString())
    expect(payload).toMatchObject({ iss: JOURNEY_ISSUER, azp: JOURNEY_ORIGIN, v: 2, o: { id: "org_journey", rol: "member" } })
    expect(header).toEqual({ alg: "RS256", typ: "JWT", kid: JOURNEY_KEY_ID })
  })
})
