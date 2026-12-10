import type { Page } from "@playwright/test"

// Answers the cookie banner as a member would, if it's showing. The iphone
// project starts as a returning visitor (P0-070.5) who answered it already,
// so the banner never appears there and an unconditional click would wait
// out the test timeout.
export async function answerCookieBanner(page: Page) {
  const answered = (await page.context().cookies()).some((cookie) => cookie.name === "ee_consent")
  if (!answered) await page.getByRole("button", { name: "Necessary only" }).click()
}
