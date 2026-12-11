import { expect, test } from "@playwright/test"

import { answerCookieBanner } from "./support/cookie-banner"
import { fullClub, PAGES } from "./support/full-club"

// P1-024.1 — every page on the smallest phones members carry: iPhone SE
// (375 × 667) and 320 px, the narrowest width browsers lay out for (WCAG
// reflow). The club is full here, not empty: long names, a long venue, every
// card with data, because that is what breaks a narrow layout.
//
// Four checks per page, all measured, no pixel snapshots:
//  1. the page never scrolls sideways;
//  2. nothing visible pokes past the screen's edge, or past the side of a
//     box that clips it (a box that scrolls sideways is fine);
//  3. every button, link and field you can tap is at least 24 × 24 px
//     (WCAG 2.2 target size, 2.5.8). Links inside a sentence are exempt, as
//     WCAG exempts them;
//  4. no text is cut short with "…".
//
// Runs in the phone (Chrome) and iphone (WebKit) projects; tablet and desktop
// widths are covered by responsive-layout.spec.ts.

type Problem = { what: string; detail: string }

// Runs in the page. Returns everything that breaks the four rules.
function measure(): Problem[] {
  const problems: Problem[] = []
  const width = document.documentElement.clientWidth
  const describe = (el: Element) => {
    const text = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 50)
    return `<${el.tagName.toLowerCase()}> "${text}"`
  }
  const visible = (el: Element) => {
    const box = el.getBoundingClientRect()
    return box.width > 1 && box.height > 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  }
  // The nearest box that stops sideways overflow: one that scrolls is a
  // choice (a wide table you can swipe), one that clips hides what pokes out.
  const clipper = (el: Element) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const x = getComputedStyle(p).overflowX
      if (x !== "visible") return { box: p, scrolls: x === "auto" || x === "scroll" }
    }
    return null
  }

  for (const el of document.body.querySelectorAll("*")) {
    // Decoration (glows, rules) is hidden from screen readers and may bleed.
    // A chart's shapes live in the SVG's own drawing space; dots at the edge
    // overhang its frame by a radius, by design.
    if (!visible(el) || el.closest("[aria-hidden=true]") || (el instanceof SVGElement && el.ownerSVGElement)) continue
    const box = el.getBoundingClientRect()
    const outer = clipper(el)
    if (outer?.scrolls) continue
    if (outer) {
      const edge = outer.box.getBoundingClientRect()
      if (box.right > edge.right + 1 || box.left < edge.left - 1) {
        problems.push({ what: "clipped", detail: `${describe(el)} spans ${Math.round(box.left)}–${Math.round(box.right)}, its box ${Math.round(edge.left)}–${Math.round(edge.right)}` })
      }
    } else if (box.right > width + 1 || box.left < -1) {
      problems.push({ what: "past the edge", detail: `${describe(el)} spans ${Math.round(box.left)}–${Math.round(box.right)} of ${width}` })
    }
  }

  // Text that doesn't fit and is cut short with "…": on a phone that hides
  // the part members need (the end of a venue, a surname).
  for (const el of document.body.querySelectorAll("*")) {
    if (!visible(el) || getComputedStyle(el).textOverflow !== "ellipsis") continue
    if (el.scrollWidth > el.clientWidth + 1) {
      problems.push({ what: "cut short", detail: `${describe(el)} needs ${el.scrollWidth} px, has ${el.clientWidth}` })
    }
  }

  const targets = document.body.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=tab]")
  for (const el of targets) {
    if (!visible(el)) continue
    // A link inside a sentence is exempt from the size rule.
    if (el.tagName === "A" && getComputedStyle(el).display === "inline") continue
    // A box or radio is sized by its label, which is the real target.
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") && el.labels?.length) continue
    const box = el.getBoundingClientRect()
    if (box.width < 23.5 || box.height < 23.5) {
      problems.push({ what: "small target", detail: `${describe(el)} is ${Math.round(box.width)} × ${Math.round(box.height)}` })
    }
  }
  return problems
}


for (const screen of [
  { name: "iPhone SE", width: 375, height: 667 },
  { name: "320 px", width: 320, height: 640 },
]) {
  test.describe(`${screen.name} (${screen.width} px)`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } })

    for (const path of PAGES) {
      test(`${path} fits, with nothing too small to tap`, async ({ page }, info) => {
        test.skip(!["phone", "iphone"].includes(info.project.name), "phone widths only")
        const unanswered = await fullClub(page)
        await page.goto(path)
        await answerCookieBanner(page)
        // Wait for every card to settle: no placeholder still loading.
        await expect(page.getByRole("status").filter({ hasText: /^(Loading|Checking)/ })).toHaveCount(0)
        await expect(page.locator("main")).not.toContainText(/Couldn't reach|couldn't load/)

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(overflow, "sideways scroll in px").toBeLessThanOrEqual(0)
        expect(await page.evaluate(measure)).toEqual([])
        expect(unanswered, "every request this page made was answered").toEqual([])

        await info.attach(`${screen.width}${path.replace(/\//g, "-") || "-home"}`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: "image/png",
        })
      })
    }

    // The floating card over every page: the cookie choice, opened from the
    // footer with its switch showing.
    test("cookie settings fit, with nothing too small to tap", async ({ page }, info) => {
      test.skip(!["phone", "iphone"].includes(info.project.name), "phone widths only")
      await fullClub(page)
      await page.goto("/cookies")
      await answerCookieBanner(page)
      await page.locator("footer").getByRole("button", { name: "Cookie settings" }).click()
      await expect(page.getByRole("switch")).toBeVisible()

      expect(await page.evaluate(measure)).toEqual([])
    })
  })
}
