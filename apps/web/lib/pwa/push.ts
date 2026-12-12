import type { ApiFetch } from "@/lib/api/client"

import { isIos, isStandalone } from "./device"

// Turning on notifications for this device (P0-068.2.2): ask permission,
// subscribe the service worker with the club's public VAPID key, and hand the
// subscription to the API (POST /api/push/subscribe, P0-068.3).
//
// The key is public by design: it only lets the push service check that pushes
// come from the holder of the matching private key, which never leaves the API.
// Next inlines NEXT_PUBLIC_* at build time, so it is set per build (P0-068.1).

/** The club's public VAPID key, or undefined until P0-068.1 sets it. */
export const PUSH_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY

/**
 * The key's raw bytes, or null if it isn't one: an uncompressed P-256 point,
 * 65 bytes starting 0x04, written as base64url (what `web-push` prints).
 */
export function vapidKeyBytes(key: string | null | undefined): Uint8Array<ArrayBuffer> | null {
  const text = key?.trim()
  if (!text || !/^[A-Za-z0-9_-]+$/.test(text)) return null
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4)
  let binary: string
  try {
    binary = atob(base64)
  } catch {
    return null
  }
  if (binary.length !== 65 || binary.charCodeAt(0) !== 4) return null
  const bytes = new Uint8Array(65)
  for (let i = 0; i < 65; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * no-key       the club hasn't set up notifications (no public key in this build)
 * ios-browser  an iPhone or iPad outside the home screen: Apple only allows push there
 * unsupported  this browser has no push at all
 * blocked      the member said no; only the browser's site settings can undo it
 * off / on     whether this device has a subscription the club can use
 */
export type PushState = "no-key" | "ios-browser" | "unsupported" | "blocked" | "off" | "on"

export type PushDevice = {
  hasKey: boolean
  ios: boolean
  standalone: boolean
  hasPush: boolean
  permission: NotificationPermission
  subscribed: boolean
}

export function pushStateFor(device: PushDevice): PushState {
  if (!device.hasKey) return "no-key"
  if (device.ios && !device.standalone) return "ios-browser"
  if (!device.hasPush) return "unsupported"
  if (device.permission === "denied") return "blocked"
  return device.subscribed && device.permission === "granted" ? "on" : "off"
}

function browserHasPush() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
}

/** Where this device stands, plus its subscription when it has one. */
export async function readPushState(
  key = PUSH_PUBLIC_KEY,
): Promise<{ state: PushState; subscription: PushSubscription | null }> {
  const hasKey = vapidKeyBytes(key) !== null
  const ios = isIos()
  const standalone = isStandalone()
  const hasPush = browserHasPush()
  const base = { hasKey, ios, standalone, hasPush, permission: "default" as NotificationPermission, subscribed: false }
  // Only touch the push APIs when they can matter: on an iPhone outside the
  // home screen the service worker may never become ready.
  if (pushStateFor({ ...base, permission: "granted", subscribed: true }) !== "on") {
    return { state: pushStateFor(base), subscription: null }
  }
  const permission = Notification.permission
  const registration = await navigator.serviceWorker.ready
  const found = await registration.pushManager.getSubscription()
  // One made under an older key can't receive the club's pushes: it counts as off.
  const subscription = found && sameKey(found.options.applicationServerKey, vapidKeyBytes(key)!) ? found : null
  return { state: pushStateFor({ ...base, permission, subscribed: subscription !== null }), subscription }
}

function sameKey(given: ArrayBuffer | null | undefined, expected: Uint8Array) {
  if (!given) return false
  const bytes = new Uint8Array(given)
  return bytes.length === expected.length && bytes.every((b, i) => b === expected[i])
}

/** Hands a subscription to the club. Renewing one it already has is fine. */
export function sendSubscription(apiFetch: ApiFetch, subscription: PushSubscription) {
  return apiFetch<{ id: string }>("/push/subscribe", { method: "POST", json: subscription.toJSON() })
}

/**
 * Asks permission (from a click: browsers refuse otherwise), subscribes and
 * tells the club. "dismissed" means the prompt was closed without an answer.
 * A failure from the browser or the API is thrown.
 */
export async function turnOnPush(apiFetch: ApiFetch, key = PUSH_PUBLIC_KEY): Promise<"on" | "blocked" | "dismissed"> {
  const applicationServerKey = vapidKeyBytes(key)
  if (!applicationServerKey) throw new Error("No public VAPID key in this build")

  const permission = await Notification.requestPermission()
  if (permission === "denied") return "blocked"
  if (permission !== "granted") return "dismissed"

  const registration = await navigator.serviceWorker.ready
  let subscription = await registration.pushManager.getSubscription()
  // Subscribed under an older key (the club rotated it): pushes signed with the
  // new key would be refused, so start over.
  if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  await sendSubscription(apiFetch, subscription)
  return "on"
}
