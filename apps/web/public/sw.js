// Early Eagles service worker (P0-067.1, ADR-0011).
//
// Hand-written and served as-is from /sw.js: no plugin, no build step.
// Deliberately caches nothing and has no fetch handler, so every request
// goes to the network and a deploy can never be masked by a stale cache.

// Activate a new version straight away instead of waiting for every tab
// to close. Safe because there are no caches to fall out of step with.
self.addEventListener("install", () => {
  self.skipWaiting()
})

// Take control of pages opened before this worker activated, so the first
// visit is controlled without a reload.
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

// --- Push (P0-068.2.1) -------------------------------------------------------
//
// The API's sender (P1-026) posts a JSON payload:
//   { "title": "...", "body": "...", "url": "/admin", "tag": "payment-..." }
// Every field is optional. A payload that isn't JSON is shown as the body.
// Browsers only allow push for user-visible messages, so every push shows a
// notification, even a malformed one.

const PUSH_FALLBACK_TITLE = "Early Eagles"
const PUSH_ICON = "/icons/icon-192.png"
const PUSH_TITLE_MAX = 120
const PUSH_BODY_MAX = 400

function pushText(value, max) {
  if (typeof value !== "string") return ""
  const text = value.trim()
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text
}

// Only a path on this site: a payload must never send a member elsewhere.
function pushTarget(value) {
  if (typeof value !== "string" || !value.startsWith("/")) return "/"
  try {
    const url = new URL(value, self.location.origin)
    if (url.origin !== self.location.origin) return "/"
    return url.pathname + url.search + url.hash
  } catch {
    return "/"
  }
}

// What a push shows, from its raw text (null when the push had no data).
function notificationFrom(raw) {
  let payload = null
  if (typeof raw === "string" && raw.trim() !== "") {
    try {
      payload = JSON.parse(raw)
    } catch {
      payload = { body: raw }
    }
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    payload = {}
  }

  const options = {
    body: pushText(payload.body, PUSH_BODY_MAX),
    icon: PUSH_ICON,
    data: { url: pushTarget(payload.url) },
  }
  const tag = pushText(payload.tag, 64)
  if (tag) {
    // A newer push about the same thing replaces the old one, and buzzes again.
    options.tag = tag
    options.renotify = true
  }
  return { title: pushText(payload.title, PUSH_TITLE_MAX) || PUSH_FALLBACK_TITLE, options }
}

self.addEventListener("push", (event) => {
  const { title, options } = notificationFrom(event.data ? event.data.text() : null)
  event.waitUntil(self.registration.showNotification(title, options))
})

// Tapping a notification brings back a window already on that page, or else
// opens one there.
async function openNotification(notification) {
  notification.close()
  const target = pushTarget(notification.data && notification.data.url)
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  for (const client of windows) {
    const url = new URL(client.url)
    if (url.origin === self.location.origin && url.pathname + url.search + url.hash === target) {
      return client.focus()
    }
  }
  return self.clients.openWindow(target)
}

self.addEventListener("notificationclick", (event) => {
  event.waitUntil(openNotification(event.notification))
})
