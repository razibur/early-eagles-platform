import { expect, test, type Page } from "@playwright/test"

import { pushStateFor, vapidKeyBytes, type PushDevice } from "../lib/pwa/push"
import { E2E_VAPID_PUBLIC_KEY } from "./fixtures/push-settings"
import { answerCookieBanner } from "./support/cookie-banner"

// P0-068.2.2: "Turn on notifications" on /account. The e2e build carries a
// public key with no private half (fixtures/push-settings.ts). The browser's
// permission prompt and push service are stubbed before the page loads, so
// each answer can be played: a real subscribe would call Google's push
// service with a key it can't verify.

const KEY_BYTES = Array.from(Buffer.from(E2E_VAPID_PUBLIC_KEY, "base64url"))
const OLD_KEY_BYTES = [4, ...Array.from({ length: 64 }, (_, i) => i)]
const SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/e2e-device-1",
  expirationTime: null,
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" },
}

type Browser = {
  permission: NotificationPermission
  answer?: NotificationPermission
  existingKey?: number[]
  subscribeFails?: boolean
  noPush?: boolean
}

type Log = { requested: number; subscribed: { userVisibleOnly: boolean; key: number[] }[]; unsubscribed: number }

async function stubBrowser(page: Page, browser: Browser) {
  await page.addInitScript(
    ({ browser, subscription }) => {
      const log = { requested: 0, subscribed: [] as unknown[], unsubscribed: 0 }
      Object.assign(window, { __push: log })
      if (browser.noPush) {
        delete (window as { PushManager?: unknown }).PushManager
        return
      }
      let permission = browser.permission
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => permission })
      Notification.requestPermission = async () => {
        log.requested++
        permission = browser.answer ?? permission
        return permission
      }
      const make = (key: Uint8Array) => {
        const made = {
          endpoint: subscription.endpoint,
          options: { userVisibleOnly: true, applicationServerKey: key.buffer },
          toJSON: () => subscription,
          unsubscribe: async () => {
            log.unsubscribed++
            current = null
            return true
          },
        }
        return made
      }
      let current: ReturnType<typeof make> | null = browser.existingKey ? make(new Uint8Array(browser.existingKey)) : null
      PushManager.prototype.getSubscription = async () => current as unknown as PushSubscription
      PushManager.prototype.subscribe = async (options?: PushSubscriptionOptionsInit) => {
        const key = new Uint8Array(options!.applicationServerKey as Uint8Array)
        log.subscribed.push({ userVisibleOnly: options!.userVisibleOnly, key: Array.from(key) })
        if (browser.subscribeFails) throw new DOMException("Registration failed - push service error", "AbortError")
        current = make(key)
        return current as unknown as PushSubscription
      }
    },
    { browser, subscription: SUBSCRIPTION },
  )
}

async function stubSubscribe(page: Page, status = 200) {
  const posted: unknown[] = []
  await page.route("**/api/push/subscribe", (route) => {
    posted.push(route.request().postDataJSON())
    return status < 400
      ? route.fulfill({ status, json: { id: "c0000000-0000-0000-0000-000000000001" } })
      : route.fulfill({ status, json: { title: "Nope", status }, contentType: "application/problem+json" })
  })
  return posted
}

async function openAccount(page: Page) {
  await page.goto("/account")
  await answerCookieBanner(page)
  return page.getByRole("region", { name: "Notifications" })
}

const log = (page: Page) => page.evaluate(() => (window as unknown as { __push: Log }).__push)
const button = (page: Page) => page.getByRole("button", { name: /Turn on notifications|Try again/ })

test.describe("in a browser with push", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name === "iphone", "an iPhone outside the home screen can't turn them on; tested below")
  })

  test("turning on asks once, subscribes with the club's key and tells the club", async ({ page }) => {
    await stubBrowser(page, { permission: "default", answer: "granted" })
    const posted = await stubSubscribe(page)
    const card = await openAccount(page)

    await expect(card.getByTestId("push-state")).toHaveText("Off")
    await button(page).click()

    await expect(card.getByTestId("push-state")).toHaveText("On")
    await expect(card.getByText("This device gets the club's alerts.", { exact: false })).toBeVisible()
    await expect(button(page)).toHaveCount(0)
    expect(posted).toEqual([SUBSCRIPTION])
    const seen = await log(page)
    expect(seen.requested).toBe(1)
    expect(seen.subscribed).toEqual([{ userVisibleOnly: true, key: KEY_BYTES }])
  })

  test("saying no shows it is blocked, and nothing is sent", async ({ page }) => {
    await stubBrowser(page, { permission: "default", answer: "denied" })
    const posted = await stubSubscribe(page)
    const card = await openAccount(page)

    await button(page).click()
    await expect(card.getByTestId("push-state")).toHaveText("Blocked")
    await expect(card.getByText("Allow them in your browser's site settings", { exact: false })).toBeVisible()
    await expect(button(page)).toHaveCount(0)
    expect(posted).toEqual([])
    expect((await log(page)).subscribed).toEqual([])
  })

  test("closing the question changes nothing and says so", async ({ page }) => {
    await stubBrowser(page, { permission: "default", answer: "default" })
    const posted = await stubSubscribe(page)
    const card = await openAccount(page)

    await button(page).click()
    await expect(card.getByRole("status")).toHaveText("Nothing changed: the question was closed without an answer.")
    await expect(card.getByTestId("push-state")).toHaveText("Off")
    await expect(button(page)).toHaveText("Try again")
    expect(posted).toEqual([])
  })

  test("a site blocked earlier is explained, with no button to press", async ({ page }) => {
    await stubBrowser(page, { permission: "denied" })
    const card = await openAccount(page)

    await expect(card.getByTestId("push-state")).toHaveText("Blocked")
    await expect(button(page)).toHaveCount(0)
  })

  test("a device already on shows On, and quietly tells the club again", async ({ page }) => {
    await stubBrowser(page, { permission: "granted", existingKey: KEY_BYTES })
    const posted = await stubSubscribe(page)
    const card = await openAccount(page)

    await expect(card.getByTestId("push-state")).toHaveText("On")
    await expect.poll(() => posted.length).toBe(1)
    expect(posted).toEqual([SUBSCRIPTION])
    expect((await log(page)).requested).toBe(0)
  })

  test("a device on under an old key counts as off and starts over", async ({ page }) => {
    await stubBrowser(page, { permission: "granted", answer: "granted", existingKey: OLD_KEY_BYTES })
    const posted = await stubSubscribe(page)
    const card = await openAccount(page)

    await expect(card.getByTestId("push-state")).toHaveText("Off")
    expect(posted).toEqual([])
    await button(page).click()

    await expect(card.getByTestId("push-state")).toHaveText("On")
    const seen = await log(page)
    expect(seen.unsubscribed).toBe(1)
    expect(seen.subscribed.map((s) => s.key)).toEqual([KEY_BYTES])
    expect(posted).toEqual([SUBSCRIPTION])
  })

  for (const [status, message] of [
    [401, "Sign in to turn on notifications."],
    [403, "Only members of this club get its notifications."],
    [400, "The club couldn't use what this browser sent. Try again later."],
    [503, "Couldn't reach the club right now."],
  ] as const) {
    test(`a ${status} from the club is explained and can be tried again`, async ({ page }) => {
      await stubBrowser(page, { permission: "default", answer: "granted" })
      await stubSubscribe(page, status)
      const card = await openAccount(page)

      await button(page).click()
      await expect(card.getByRole("status")).toHaveText(message)
      await expect(card.getByTestId("push-state")).toHaveText("Off")
      await expect(button(page)).toHaveText("Try again")
    })
  }

  test("the push service failing is explained in words", async ({ page }) => {
    await stubBrowser(page, { permission: "default", answer: "granted", subscribeFails: true })
    const posted = await stubSubscribe(page)
    const card = await openAccount(page)

    await button(page).click()
    await expect(card.getByRole("status")).toHaveText("This browser couldn't set up notifications. Try again later.")
    expect(posted).toEqual([])
  })

  test("a browser without push says so", async ({ page }) => {
    await stubBrowser(page, { permission: "default", noPush: true })
    const card = await openAccount(page)

    await expect(card.getByTestId("push-state")).toHaveText("Not here")
    await expect(button(page)).toHaveCount(0)
  })
})

test.describe("on an iPhone in Safari", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  })

  test("explains the home screen comes first, and asks nothing", async ({ page }) => {
    const posted = await stubSubscribe(page)
    const card = await openAccount(page)

    await expect(card.getByTestId("push-state")).toHaveText("Home screen first")
    await expect(card.getByText("tap Share, then Add to Home Screen", { exact: false })).toBeVisible()
    await expect(button(page)).toHaveCount(0)
    expect(posted).toEqual([])
  })
})

test.describe("pure", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure, one project is enough")
  })

  test("vapidKeyBytes takes a base64url P-256 point and nothing else", () => {
    expect(Array.from(vapidKeyBytes(E2E_VAPID_PUBLIC_KEY)!)).toEqual(KEY_BYTES)
    expect(vapidKeyBytes(`  ${E2E_VAPID_PUBLIC_KEY}\n`)).not.toBeNull()
    expect(vapidKeyBytes(undefined)).toBeNull()
    expect(vapidKeyBytes("")).toBeNull()
    expect(vapidKeyBytes(E2E_VAPID_PUBLIC_KEY.slice(0, -4))).toBeNull()
    expect(vapidKeyBytes(Buffer.from(E2E_VAPID_PUBLIC_KEY, "base64url").toString("base64"))).toBeNull()
    expect(vapidKeyBytes(Buffer.from([2, ...KEY_BYTES.slice(1)]).toString("base64url"))).toBeNull()
  })

  test("pushStateFor puts the reasons in order", () => {
    const ready: PushDevice = { hasKey: true, ios: false, standalone: false, hasPush: true, permission: "default", subscribed: false }
    expect(pushStateFor(ready)).toBe("off")
    expect(pushStateFor({ ...ready, hasKey: false, ios: true, hasPush: false })).toBe("no-key")
    expect(pushStateFor({ ...ready, ios: true, hasPush: false })).toBe("ios-browser")
    expect(pushStateFor({ ...ready, ios: true, standalone: true, permission: "granted", subscribed: true })).toBe("on")
    expect(pushStateFor({ ...ready, hasPush: false })).toBe("unsupported")
    expect(pushStateFor({ ...ready, permission: "denied", subscribed: true })).toBe("blocked")
    expect(pushStateFor({ ...ready, subscribed: true })).toBe("off")
    expect(pushStateFor({ ...ready, permission: "granted", subscribed: true })).toBe("on")
  })
})
