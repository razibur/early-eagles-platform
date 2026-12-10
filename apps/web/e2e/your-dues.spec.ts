import { expect, test, type Page } from "@playwright/test"

import { quietHome } from "./support/quiet-home"
import { dueSummary, formatDueDate, isMyDues, type DueSession } from "../lib/payments/dues"

// P1-032.4 — your dues on the member home, from GET /me/dues (stubbed). A
// Sunday with nothing reported, or sent back, can be reported from the list.

const NOW = new Date("2026-12-09T15:00:00Z")

const due = (sessionId: string, date: string, amountCents: number, payment: DueSession["payment"] = null): DueSession => ({
  sessionId,
  date,
  startTime: "07:00:00",
  venue: "Hall",
  amountCents,
  payment,
})

const owing = {
  sessions: [
    due("s1", "2025-12-28", 1500),
    due("s2", "2026-11-15", 1200, { status: "Reported", amountCents: 1200, rejectionReason: null }),
    due("s3", "2026-11-22", 1500, { status: "Rejected", amountCents: 1500, rejectionReason: "No transfer with that reference" }),
  ],
  totalCents: 4200,
}

type Stub = { status: number; body: unknown }

async function open(page: Page, first: Stub = { status: 200, body: owing }, after?: Stub) {
  const reports: { id: string; body: unknown }[] = []
  let calls = 0
  await page.clock.setFixedTime(NOW)
  await quietHome(page)
  await page.route(
    (url) => url.pathname === "/api/me/dues",
    (route) => {
      const answer = calls++ === 0 || !after ? first : after
      return route.fulfill({ status: answer.status, json: answer.body, contentType: answer.status < 400 ? "application/json" : "application/problem+json" })
    },
  )
  await page.route("**/api/sessions/*/payment-report", (route) => {
    reports.push({ id: new URL(route.request().url()).pathname.split("/")[3], body: route.request().postDataJSON() })
    return route.fulfill({ status: 200, json: { paymentId: "p9" } })
  })
  await page.goto("/")
  const answered = (await page.context().cookies()).some((cookie) => cookie.name === "ee_consent")
  if (!answered) await page.getByRole("button", { name: "Necessary only" }).click()
  return { card: page.getByRole("region", { name: "Your dues", exact: true }), reports, calls: () => calls }
}

test("owing: the total, a summary, and each Sunday oldest first with its state", async ({ page }) => {
  const { card } = await open(page)

  await expect(card.getByText("$42", { exact: true })).toBeVisible()
  await expect(card.getByText("3 Sundays to settle, 1 waiting for your admin")).toBeVisible()
  const rows = card.getByRole("list", { name: "Sundays to settle" }).getByRole("listitem")
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText("Sun, Dec 28, 2025 · $15")
  await expect(rows.nth(0)).toContainText("Not paid yet.")
  await expect(rows.nth(1)).toContainText("Sun, Nov 15 · $12")
  await expect(rows.nth(1)).toContainText("Reported, waiting for your admin to confirm.")
  await expect(rows.nth(1).getByRole("button")).toHaveCount(0)
  await expect(rows.nth(2)).toContainText("Your report wasn't confirmed.")
  await expect(rows.nth(2)).toContainText("Not confirmed: No transfer with that reference")
  await expect(rows.nth(2).getByRole("button", { name: "Report again for Sun, Nov 22" })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0)
})

test("reporting a past Sunday sends it for that session and refreshes the list", async ({ page }) => {
  const { card, reports, calls } = await open(page, { status: 200, body: owing }, {
    status: 200,
    body: { sessions: [{ ...owing.sessions[0], payment: { status: "Reported", amountCents: 1500, rejectionReason: null } }, ...owing.sessions.slice(1)], totalCents: 4200 },
  })

  await card.getByRole("button", { name: "I've paid for Sun, Dec 28, 2025" }).click()
  await card.getByLabel("Name on the transfer").fill("  A Rahman ")
  await card.getByLabel("Zelle reference").fill("ZL-77")
  await card.getByRole("button", { name: "Send" }).click()

  await expect(card.getByText("3 Sundays to settle, 2 waiting for your admin")).toBeVisible()
  expect(reports).toEqual([{ id: "s1", body: { senderName: "A Rahman", reference: "ZL-77" } }])
  expect(calls()).toBe(2)
})

test("nothing owed is all square", async ({ page }) => {
  const { card } = await open(page, { status: 200, body: { sessions: [], totalCents: 0 } })

  await expect(card.getByText("All square")).toBeVisible()
  await expect(card.getByText("Nothing owed for the Sundays you've played.")).toBeVisible()
  await expect(card.getByRole("list")).toHaveCount(0)
})

for (const [status, message] of [
  [401, "Sign in to see your dues."],
  [403, "You're not on this club's roster yet. Your club's admin adds you."],
  [404, "Dues aren't open at this address yet."],
  [500, "Couldn't reach the club right now."],
] as const) {
  test(`a ${status} from the API is explained`, async ({ page }) => {
    const { card } = await open(page, { status, body: { status } })
    await expect(card.getByText(message)).toBeVisible()
  })
}

test.describe("dues wording", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure; run once")
  })

  test("the summary counts Sundays and those waiting", () => {
    expect(dueSummary([due("a", "2026-01-04", 1500)])).toBe("1 Sunday to settle")
    expect(dueSummary(owing.sessions)).toBe("3 Sundays to settle, 1 waiting for your admin")
    const waiting = { status: "Reported" as const, amountCents: 1500, rejectionReason: null }
    expect(dueSummary([due("a", "2026-01-04", 1500, waiting), due("b", "2026-01-11", 1500, waiting)])).toBe("2 Sundays to settle, all waiting for your admin")
  })

  test("dates show the year only when it isn't this one", () => {
    expect(formatDueDate("2026-11-22", NOW)).toBe("Sun, Nov 22")
    expect(formatDueDate("2025-12-28", NOW)).toBe("Sun, Dec 28, 2025")
  })

  test("the shape check", () => {
    expect(isMyDues(owing)).toBe(true)
    expect(isMyDues({ sessions: [{ sessionId: "x" }], totalCents: 0 })).toBe(false)
    expect(isMyDues([])).toBe(false)
  })
})
