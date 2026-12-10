"use client"

import { useSyncExternalStore } from "react"

import { formatEdition, isoDay } from "@/lib/editorial/edition"

// Today's date for the masthead (P1-032.5). Read on the device after
// hydration: a Server Component would print the build's date, and reading the
// clock during server rendering would not match the browser's. The server
// renders nothing; the line fills in on the first client render.

const noSubscription = () => () => {}

export function EditionDate() {
  // Strings compare by value, so a fresh snapshot each render is still stable.
  const today = useSyncExternalStore(noSubscription, () => isoDay(new Date()), () => null)
  if (today === null) return null
  const [year, month, day] = today.split("-").map(Number)
  return <time dateTime={today}>{formatEdition(new Date(year, month - 1, day))}</time>
}
