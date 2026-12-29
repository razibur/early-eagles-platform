import { readFileSync } from "node:fs"
import path from "node:path"

import { expect, test } from "@playwright/test"

import { RESERVED_SLUGS } from "../lib/tenancy/reserved-slugs"
import { SUPPORTED_BASE_DOMAINS, extractTenantSlug } from "../lib/tenancy/subdomain"

// P0-077.1 — the web app's slug extraction. Every case below is copied from
// the API's SubdomainExtractorTests, so the two can't silently disagree about
// which tenant a host belongs to. Pure function tests: no browser needed, so
// they run once rather than per viewport.
test.describe("extractTenantSlug matches the API's SubdomainExtractor", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  const resolves: [string, string][] = [
    ["early-eagles.earlyeagles.club", "early-eagles"],
    ["eagles.earlyeagles.club", "eagles"],
    ["a1b2c3.earlyeagles.club", "a1b2c3"],
    ["early-eagles.localhost", "early-eagles"],
    ["eagles.localhost", "eagles"],
    ["early-eagles.localhost:3000", "early-eagles"],
    ["early-eagles.earlyeagles.club:443", "early-eagles"],
    ["EARLY-EAGLES.EARLYEAGLES.CLUB", "early-eagles"],
    ["www-badminton.earlyeagles.club", "www-badminton"],
    ["api2.localhost", "api2"],
  ]
  for (const [host, slug] of resolves) {
    test(`${host} → ${slug}`, () => {
      expect(extractTenantSlug(host)).toBe(slug)
    })
  }

  const rejects: (string | null)[] = [
    null,
    "",
    "   ",
    "earlyeagles.club",
    "localhost",
    "localhost:3000",
    "slug.example.com",
    "eagles.notearlyeagles.club",
    "foo.bar",
    "a.b.earlyeagles.club",
    "api.staging.earlyeagles.club",
    "foo.bar.localhost",
    ".earlyeagles.club",
    ".localhost",
    "127.0.0.1",
    "127.0.0.1:3000",
    "192.168.1.1",
    "[::1]",
    "[::1]:3000",
    "[2001:db8::1]:443",
    // Reserved labels are the platform, like the bare domain (P2-010.2).
    "www.earlyeagles.club",
    "WWW.earlyeagles.club",
    "api.earlyeagles.club",
    "status.earlyeagles.club:443",
    "www.localhost:3000",
  ]
  for (const host of rejects) {
    test(`${JSON.stringify(host)} → no tenant`, () => {
      expect(extractTenantSlug(host)).toBeNull()
    })
  }

  test("the reserved names are exactly the API's", () => {
    // The API's list is the authority; read it from its source.
    const source = readFileSync(path.join(__dirname, "../../api/src/EarlyEagles.Domain/Tenants/ReservedSlugs.cs"), "utf8")
    const block = source.slice(source.indexOf("All ="), source.indexOf("];"))
    const api = [...block.matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1])
    expect(api.length).toBeGreaterThan(50)
    expect([...RESERVED_SLUGS]).toEqual(api)
  })

  test("supports both prod and dev base domains", () => {
    expect(SUPPORTED_BASE_DOMAINS).toContain("earlyeagles.club")
    expect(SUPPORTED_BASE_DOMAINS).toContain("localhost")
  })
})

// P0-077.2 — the slug reaches the page through TenantProvider. Chrome resolves
// any *.localhost name to loopback itself, so no hosts-file edit is needed.
test.describe("tenant context", () => {
  // Same port as playwright.config.ts's baseURL.
  const port = 3200

  test("a tenant subdomain renders its slug in the top bar", async ({ page }) => {
    await page.goto(`http://alpha.localhost:${port}/`)
    await expect(page.locator("header [data-tenant-slug]")).toHaveAttribute("data-tenant-slug", "alpha")
    await expect(page.locator("header [data-tenant-slug]")).toHaveText("alpha")
  })

  test("www. is the platform, like the bare host (P2-010.2)", async ({ page }) => {
    await page.goto(`http://www.localhost:${port}/`)
    await expect(page.locator("header [data-tenant-slug]")).toHaveCount(0)
    await expect(page.locator("header").getByText("Club HQ", { exact: true })).toBeVisible()
  })

  test("the bare host has no tenant", async ({ page }) => {
    await page.goto("/")
    await expect(page.locator("header [data-tenant-slug]")).toHaveCount(0)
    await expect(page.locator("header").getByText("Club HQ", { exact: true })).toBeVisible()
  })
})
