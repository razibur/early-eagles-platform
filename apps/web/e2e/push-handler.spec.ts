import { expect, test, type Page, type Worker } from "@playwright/test"

// P0-068.2.1: what public/sw.js does with a push and with a tap on its
// notification. No VAPID keys needed: Chrome's DevTools protocol delivers a
// push straight to the registered worker (ServiceWorker.deliverPushMessage),
// the way the Application panel's "Push" button does.
//
// Chrome only, so desktop only: the iphone project blocks service workers,
// and the layout projects add nothing to a worker test.

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "service worker behaviour, one Chrome is enough")
})

type Shown = { title: string; body: string; icon: string; tag: string; url: unknown }

async function controlledPage(page: Page): Promise<{ worker: Worker; push: (data: string) => Promise<void> }> {
  await page.context().grantPermissions(["notifications"])
  const cdp = await page.context().newCDPSession(page)
  const registrations = new Map<string, string>()
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations: list }) => {
    for (const r of list) if (!r.isDeleted) registrations.set(r.scopeURL, r.registrationId)
  })
  await cdp.send("ServiceWorker.enable")

  const workerEvent = page.context().waitForEvent("serviceworker")
  await page.goto("/cookies")
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  const worker = page.context().serviceWorkers()[0] ?? (await workerEvent)

  const origin = new URL(page.url()).origin
  await expect.poll(() => registrations.get(`${origin}/`)).toBeTruthy()
  return {
    worker,
    push: async (data: string) => {
      await cdp.send("ServiceWorker.deliverPushMessage", {
        origin,
        registrationId: registrations.get(`${origin}/`)!,
        data,
      })
    },
  }
}

function shown(page: Page): Promise<Shown[]> {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const list = await registration.getNotifications()
    return list.map((n) => ({ title: n.title, body: n.body, icon: n.icon, tag: n.tag, url: n.data?.url }))
  })
}

async function onlyNotification(page: Page): Promise<Shown> {
  await expect.poll(async () => (await shown(page)).length).toBe(1)
  return (await shown(page))[0]
}

test("a push shows its title, body and icon, and remembers where to go", async ({ page }) => {
  const { push } = await controlledPage(page)
  await push(
    JSON.stringify({ title: "Rahim reported $15", body: "Zelle, for Sunday Nov 29.", url: "/admin?s=1#dues", tag: "payment-1" }),
  )

  const n = await onlyNotification(page)
  expect(n.title).toBe("Rahim reported $15")
  expect(n.body).toBe("Zelle, for Sunday Nov 29.")
  expect(new URL(n.icon).pathname).toBe("/icons/icon-192.png")
  expect(n.tag).toBe("payment-1")
  expect(n.url).toBe("/admin?s=1#dues")
})

test("a newer push with the same tag replaces the old notification", async ({ page }) => {
  const { push } = await controlledPage(page)
  await push(JSON.stringify({ title: "First", tag: "sunday" }))
  await expect.poll(async () => (await shown(page)).map((n) => n.title)).toEqual(["First"])
  await push(JSON.stringify({ title: "Second", tag: "sunday" }))
  await expect.poll(async () => (await shown(page)).map((n) => n.title)).toEqual(["Second"])
})

test("a push that isn't JSON still shows, with its text as the body", async ({ page }) => {
  const { push } = await controlledPage(page)
  await push("Courts are flooded, no play today")

  const n = await onlyNotification(page)
  expect(n.title).toBe("Early Eagles")
  expect(n.body).toBe("Courts are flooded, no play today")
  expect(n.url).toBe("/")
})

test("an empty or odd payload still shows the club's name", async ({ page }) => {
  const { push } = await controlledPage(page)
  await push(JSON.stringify(["not", "an", "object"]))

  const n = await onlyNotification(page)
  expect(n.title).toBe("Early Eagles")
  expect(n.body).toBe("")
  expect(n.tag).toBe("")
})

test("a link off the site is replaced by the home page", async ({ page }) => {
  const { push } = await controlledPage(page)
  await push(JSON.stringify({ title: "Phish", url: "//evil.example/steal" }))
  expect((await onlyNotification(page)).url).toBe("/")
})

test("long text is cut short with an ellipsis", async ({ page }) => {
  const { push } = await controlledPage(page)
  await push(JSON.stringify({ title: "T".repeat(300), body: "B".repeat(1000) }))

  const n = await onlyNotification(page)
  expect(n.title).toHaveLength(120)
  expect(n.title.endsWith("…")).toBe(true)
  expect(n.body).toHaveLength(400)
})

// The tap itself can't be clicked from a test, so these call the worker's
// handler with stand-in windows and check which one it picks.
type ClickResult = { closed: boolean; focused: string | null; opened: string | null }

function tap(worker: Worker, url: unknown, openWindows: string[]): Promise<ClickResult> {
  return worker.evaluate(
    async ({ url, openWindows }) => {
      const result = { closed: false, focused: null as string | null, opened: null as string | null }
      const windows = openWindows.map((href) => ({
        url: new URL(href, self.location.origin).href,
        focus: async () => {
          result.focused = href
        },
      }))
      Object.defineProperty(self, "clients", {
        configurable: true,
        value: {
          matchAll: async () => windows,
          openWindow: async (target: string) => {
            result.opened = target
          },
        },
      })
      const notification = { data: { url }, close: () => (result.closed = true) }
      await (self as unknown as { openNotification: (n: unknown) => Promise<unknown> }).openNotification(notification)
      return result
    },
    { url, openWindows },
  )
}

test("tapping brings back a window already on that page", async ({ page }) => {
  const { worker } = await controlledPage(page)
  expect(await tap(worker, "/admin", ["/", "/admin", "https://elsewhere.example/admin"])).toEqual({
    closed: true,
    focused: "/admin",
    opened: null,
  })
})

test("tapping opens the page when no window shows it", async ({ page }) => {
  const { worker } = await controlledPage(page)
  expect(await tap(worker, "/sessions", ["/", "https://elsewhere.example/sessions"])).toEqual({
    closed: true,
    focused: null,
    opened: "/sessions",
  })
})

test("tapping a notification with a bad link opens the home page", async ({ page }) => {
  const { worker } = await controlledPage(page)
  expect(await tap(worker, "https://evil.example/", [])).toEqual({ closed: true, focused: null, opened: "/" })
})
