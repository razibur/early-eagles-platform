// What kind of device and window the app is running in, for the install card
// (P1-023) and notifications (P0-068.2.2). Browser-only: call from effects or
// event handlers, never during server rendering.

/** Opened from the home screen (iOS) or as an installed app (everywhere else). */
export function isStandalone() {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || window.matchMedia("(display-mode: standalone)").matches
}

/** iPhone, iPod or iPad, whatever browser: they all run Safari's engine. */
export function isIos() {
  const { userAgent, maxTouchPoints } = navigator
  // iPadOS Safari reports itself as a Mac; only the touch points give it away.
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}
