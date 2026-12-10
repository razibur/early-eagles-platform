import { expect, test } from "@playwright/test"

import { quietHome } from "./support/quiet-home"
import { formatEdition, isoDay } from "../lib/editorial/edition"

// P1-032.5 — the masthead's edition line shows today on the device's clock,
// not a date fixed at build time.

test.use({ timezoneId: "America/New_York" })

for (const [label, now, text, iso] of [
  ["a weekday", "2026-12-09T15:00:00Z", "Wed, Dec 9", "2026-12-09"],
  ["a Sunday", "2026-12-13T15:00:00Z", "Match Day · Sun, Dec 13", "2026-12-13"],
  // 11 pm in New York is already the next day in UTC: the device's own date wins.
  ["late evening", "2026-12-10T04:00:00Z", "Wed, Dec 9", "2026-12-09"],
] as const) {
  test(`on ${label} the edition line shows that date`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(now))
    await quietHome(page)
    await page.goto("/")

    const edition = page.locator("main header time")
    await expect(edition).toHaveText(text)
    await expect(edition).toHaveAttribute("datetime", iso)
    await expect(page.getByText("24.05.26")).toHaveCount(0)
  })
}

test("formatting", ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure; run once")
  expect(formatEdition(new Date(2026, 0, 4))).toBe("Match Day · Sun, Jan 4")
  expect(formatEdition(new Date(2026, 0, 5))).toBe("Mon, Jan 5")
  expect(isoDay(new Date(2026, 0, 5))).toBe("2026-01-05")
})
