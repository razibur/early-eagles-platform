import { expect, test, type Page } from "@playwright/test"

import { fullClub, PAGES } from "./support/full-club"

// P1-024.2 — the floating card (cookie banner, install card) sits over the
// bottom of the screen until it's answered. The page must still be usable
// under it: scrolled to the end, the page's last card and the footer's
// Cookie settings come out above the card, and a tap on Cookie settings
// lands on it, not on the card. Smallest phones, busy club, every page.
//
// Starts as a first-time visitor in every project, so the banner shows.
test.use({ storageState: { cookies: [], origins: [] } })

const dialog = (page: Page) => page.getByRole("dialog")

async function offerInstall(page: Page) {
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true })
    Object.assign(event, { prompt: () => Promise.resolve() })
    window.dispatchEvent(event)
  })
}

// Each card state a member can meet on a first visit.
const cards: { name: string; show: (page: Page) => Promise<void> }[] = [
  { name: "cookie banner", show: async (page) => await expect(dialog(page)).toHaveAccessibleName("Cookies, briefly") },
  {
    name: "cookie settings",
    show: async (page) => {
      await dialog(page).getByRole("button", { name: "Preferences" }).click()
      await expect(dialog(page)).toHaveAccessibleName("Cookie settings")
    },
  },
  {
    // Chrome gets an Install button; an iPhone gets the Share-menu steps.
    name: "install card",
    show: async (page) => {
      // The banner shows once the page is listening for the browser's offer.
      await expect(dialog(page)).toHaveAccessibleName("Cookies, briefly")
      await offerInstall(page)
      await dialog(page).getByRole("button", { name: "Necessary only" }).click()
      await expect(dialog(page)).toHaveAccessibleName("Keep the club a tap away")
    },
  },
]

type Room = { cardTop: number; lastBottom: number; footerBottom: number; footerTappable: boolean; viewport: number }

// Runs in the page, scrolled to the end.
function room(): Room {
  const card = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
  const main = document.querySelector("main")!
  const last = [...main.querySelectorAll("*")].filter((el) => {
    const box = el.getBoundingClientRect()
    return box.height > 1 && el.checkVisibility()
  })
  const lastBottom = Math.max(...last.map((el) => el.getBoundingClientRect().bottom))
  const button = [...document.querySelectorAll("footer button")].find((b) => b.textContent?.trim() === "Cookie settings")!
  const target = button.getBoundingClientRect()
  const hit = document.elementFromPoint(target.left + target.width / 2, target.top + target.height / 2)
  return {
    cardTop: card.top,
    lastBottom,
    footerBottom: target.bottom,
    footerTappable: !!hit && button.contains(hit),
    viewport: window.innerHeight,
  }
}

for (const screen of [
  { name: "iPhone SE", width: 375, height: 667 },
  { name: "320 px", width: 320, height: 640 },
]) {
  test.describe(`${screen.name} (${screen.width} px)`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } })

    for (const card of cards) {
      for (const path of PAGES) {
        test(`${path}: the end of the page scrolls clear of the ${card.name}`, async ({ page }, info) => {
          test.skip(!["phone", "iphone"].includes(info.project.name), "phone widths only")
          await fullClub(page)
          await page.goto(path)
          await card.show(page)
          await expect(page.getByRole("status").filter({ hasText: /^(Loading|Checking)/ })).toHaveCount(0)

          // Let the card finish sliding in and the page take its new padding.
          await page.waitForTimeout(600)
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
          const measured = await page.evaluate(room)

          expect(measured.lastBottom, "page's last content ends above the card").toBeLessThanOrEqual(measured.cardTop)
          expect(measured.footerBottom, "footer's Cookie settings ends above the card").toBeLessThanOrEqual(measured.cardTop)
          expect(measured.footerTappable, "a tap on Cookie settings lands on it").toBe(true)
        })
      }
    }
  })
}
