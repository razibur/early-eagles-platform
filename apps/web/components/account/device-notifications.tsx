"use client"

import { useEffect, useId, useState } from "react"

import { useApiFetch } from "@/components/providers/api-provider"
import { ApiError } from "@/lib/api/client"
import { readPushState, sendSubscription, turnOnPush, type PushState } from "@/lib/pwa/push"
import { cn } from "@/lib/utils"

// Notifications on this device (P0-068.2.2), on /account under the panel.
// Each device is turned on by itself: a phone and a laptop are two
// subscriptions. One big word says where this device stands; the line under it
// says what to do about it, in words, including the cases where nothing on
// this page can help (an iPhone outside the home screen, a blocked site).

type View = PushState | "checking" | "working"

const word: Record<View, string> = {
  checking: "",
  working: "Off",
  "no-key": "Not yet",
  "ios-browser": "Home screen first",
  unsupported: "Not here",
  blocked: "Blocked",
  off: "Off",
  on: "On",
}

const tone: Record<View, string> = {
  checking: "",
  working: "text-shuttle",
  "no-key": "text-muted-foreground",
  "ios-browser": "text-foreground",
  unsupported: "text-muted-foreground",
  blocked: "text-live",
  off: "text-shuttle",
  on: "text-primary",
}

const dot: Record<View, string> = {
  checking: "bg-rule",
  working: "bg-shuttle",
  "no-key": "bg-rule",
  "ios-browser": "bg-rule",
  unsupported: "bg-rule",
  blocked: "bg-live",
  off: "bg-shuttle",
  on: "bg-primary",
}

const explain: Record<Exclude<View, "checking">, string> = {
  working: "Answer your browser's question to finish.",
  "no-key": "The club hasn't set up notifications yet. Nothing to do on your side.",
  "ios-browser":
    "On iPhone and iPad, notifications only work once the app is on the home screen: in Safari, tap Share, then Add to Home Screen, and open it from there.",
  unsupported: "This browser can't show the club's notifications. Try Chrome, Edge, Firefox or Safari.",
  blocked: "Notifications are blocked for this site. Allow them in your browser's site settings, then come back to this page.",
  off: "Turn them on to hear from the club on this device, even when the app is closed.",
  on: "This device gets the club's alerts. Each phone or computer is turned on by itself.",
}

export function DeviceNotifications() {
  const apiFetch = useApiFetch()
  const headingId = useId()
  const [view, setView] = useState<View>("checking")
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    readPushState()
      .then(async ({ state, subscription }) => {
        if (!active) return
        setView(state)
        // Already on in this browser: tell the club again, in case it never
        // heard (the first send failed) or lost it. The API renews, not doubles.
        if (state === "on" && subscription) {
          try {
            await sendSubscription(apiFetch, subscription)
          } catch (error) {
            if (!active) return
            setView("off")
            setProblem(problemText(error))
          }
        }
      })
      .catch(() => {
        if (active) setView("unsupported")
      })
    return () => {
      active = false
    }
  }, [apiFetch])

  async function turnOn() {
    setProblem(null)
    setView("working")
    try {
      const answer = await turnOnPush(apiFetch)
      if (answer === "dismissed") {
        setView("off")
        setProblem("Nothing changed: the question was closed without an answer.")
      } else {
        setView(answer)
      }
    } catch (error) {
      setView("off")
      setProblem(problemText(error))
    }
  }

  return (
    <section aria-labelledby={headingId} className="mt-10">
      <h2 id={headingId} className="display text-3xl text-foreground md:text-4xl">
        Notifications
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">The club&apos;s alerts on this phone or computer.</p>

      <div className="mt-6 rounded-lg bg-card ring-1 ring-rule" aria-busy={view === "checking"}>
        <div className="grid gap-1 px-5 py-4 sm:grid-cols-[12rem_1fr] sm:items-center sm:gap-6">
          <span className="label text-muted-foreground">On this device</span>
          {view === "checking" ? (
            // A local check that takes milliseconds: hold the space, announce nothing.
            <span aria-hidden className="block h-8" />
          ) : (
            <p className="flex items-center gap-3" data-testid="push-state">
              <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", dot[view])} />
              <span className={cn("font-display text-3xl font-extrabold uppercase leading-none tracking-tight", tone[view])}>
                {word[view]}
              </span>
            </p>
          )}
        </div>

        {view !== "checking" && (
          <div className="border-t border-rule px-5 py-4">
            <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{explain[view]}</p>
            {(view === "off" || view === "working") && (
              <button
                type="button"
                onClick={turnOn}
                disabled={view === "working"}
                className="mt-4 min-h-11 rounded-md bg-primary px-6 text-sm font-bold uppercase tracking-[0.12em] text-primary-foreground transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
              >
                {view === "working" ? "Turning on…" : problem ? "Try again" : "Turn on notifications"}
              </button>
            )}
            <p role="status" aria-live="polite" className="mt-3 text-sm text-live empty:hidden">
              {problem}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function problemText(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in to turn on notifications."
    if (error.status === 403) return "Only members of this club get its notifications."
    if (error.status === 400) return "The club couldn't use what this browser sent. Try again later."
    return "Couldn't reach the club right now."
  }
  return "This browser couldn't set up notifications. Try again later."
}
