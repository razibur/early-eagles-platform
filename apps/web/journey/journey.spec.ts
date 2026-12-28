import { expect, test, type Locator, type Page } from "@playwright/test"

import { JOURNEY_VENUE } from "./fixtures/journey-settings"
import { signInAs } from "./fixtures/tokens"

// P1-029.5 — the Sunday loop, end to end against the real API and Postgres:
// the member says they're in for next Sunday, reports paying for last Sunday,
// the admin confirms it on the club desk, and the member's dues and year show
// it. Nothing is stubbed; each step reads what the previous one wrote. The
// steps share one database, so they run in order and stop at the first failure.
test.describe.configure({ mode: "serial" })

const MEMBER_NAME = "Journey Member"
const REFERENCE = "JRNY-0001"

const figure = (card: Locator, label: string) => card.getByRole("term").filter({ hasText: label }).locator("xpath=following-sibling::dd[1]")

async function home(page: Page, user: "member" | "admin") {
  await signInAs(page, user)
  await page.goto("/")
}

test("the member starts owing for last Sunday, with one Sunday played", async ({ page }) => {
  await home(page, "member")

  const dues = page.getByRole("region", { name: "Your dues", exact: true })
  await expect(dues.getByText("$15", { exact: true })).toBeVisible()
  await expect(dues.getByRole("list", { name: "Sundays to settle" }).getByRole("listitem")).toHaveCount(1)

  const year = page.getByRole("region", { name: "Your year" })
  await expect(figure(year, "Played")).toHaveText("1")
  await expect(figure(year, "Paid")).toHaveText("0")
})

test("the member says they're in for next Sunday, and it stays said", async ({ page }) => {
  await home(page, "member")
  const card = page.getByRole("article").filter({ hasText: JOURNEY_VENUE })
  await expect(card.getByText("Are you playing?")).toBeVisible()

  // The card shows the answer at once; wait for the API to have it before
  // reloading, or the reload cancels the request.
  const saved = page.waitForResponse((r) => r.request().method() === "PUT" && /\/api\/sessions\/[^/]+\/rsvp$/.test(new URL(r.url()).pathname))
  await card.getByRole("button", { name: /I'm in/ }).click()
  await expect(card.getByRole("button", { name: /I'm in/ })).toHaveAttribute("aria-pressed", "true")
  expect((await saved).ok()).toBe(true)

  // From the database, not the page's memory.
  await page.reload()
  await expect(page.getByRole("article").filter({ hasText: JOURNEY_VENUE }).getByRole("button", { name: /I'm in/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
})

test("the member reports paying for last Sunday", async ({ page }) => {
  await home(page, "member")
  const dues = page.getByRole("region", { name: "Your dues", exact: true })

  await dues.getByRole("button", { name: /^I've paid for / }).click()
  await dues.getByLabel("Name on the transfer").fill(MEMBER_NAME)
  await dues.getByLabel("Zelle reference").fill(REFERENCE)
  const sent = page.waitForResponse((r) => r.request().method() !== "GET" && /\/api\/sessions\/[^/]+\/payment-report$/.test(new URL(r.url()).pathname))
  await dues.getByRole("button", { name: "Send" }).click()
  expect((await sent).ok()).toBe(true)

  await expect(dues).toContainText("Reported, waiting for your admin to confirm.")
  await page.reload()
  await expect(page.getByRole("region", { name: "Your dues", exact: true })).toContainText("Reported, waiting for your admin to confirm.")
})

test("the admin finds the report on the club desk and confirms it", async ({ page }) => {
  await signInAs(page, "admin")
  await page.goto("/admin")
  await expect(page.getByRole("heading", { name: "Club desk" })).toBeVisible()

  const toCheck = page.getByRole("region", { name: "To check" })
  await expect(toCheck.getByText(MEMBER_NAME).first()).toBeVisible()
  await expect(toCheck.getByText(REFERENCE)).toBeVisible()

  const confirmed = page.waitForResponse((r) => r.request().method() === "POST" && /\/confirm$/.test(new URL(r.url()).pathname))
  await page.getByRole("button", { name: `Confirm ${MEMBER_NAME}'s payment` }).click()
  expect((await confirmed).ok()).toBe(true)

  await expect(page.getByRole("region", { name: "To check" })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole("heading", { name: "Club desk" })).toBeVisible()
  await expect(page.getByRole("button", { name: `Confirm ${MEMBER_NAME}'s payment` })).toHaveCount(0)
})

test("the member is all square, and their year counts the payment", async ({ page }) => {
  await home(page, "member")

  const dues = page.getByRole("region", { name: "Your dues", exact: true })
  await expect(dues.getByText("All square")).toBeVisible()

  const year = page.getByRole("region", { name: "Your year" })
  await expect(figure(year, "Played")).toHaveText("1")
  await expect(figure(year, "Paid")).toHaveText("1")
})
