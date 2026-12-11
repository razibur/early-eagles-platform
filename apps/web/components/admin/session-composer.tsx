"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useId, useState } from "react"

import { useApiFetch } from "@/components/providers/api-provider"
import { describeSession } from "@/lib/sessions/next-session"
import { comingSunday, DEFAULT_FEE, DEFAULT_START, feeToCents, sessionProblem, toPayload, VENUE_MAX, type SessionPayload } from "@/lib/sessions/session-form"

// The admin's session form on /admin (P1-037.1): day, start time, venue and
// fee, sent to POST /sessions (P1-006). Every session view (home card, roll
// call, /sessions) shares the "sessions" key prefix, so one invalidation
// brings the new Sunday onto all of them.

export const POST_SESSION_ID = "post-session"

export function SessionComposer() {
  const apiFetch = useApiFetch()
  const queryClient = useQueryClient()
  const ids = { date: useId(), time: useId(), venue: useId(), fee: useId() }
  const [date, setDate] = useState(() => comingSunday(new Date()))
  const [startTime, setStartTime] = useState(DEFAULT_START)
  const [venue, setVenue] = useState("")
  const [fee, setFee] = useState(DEFAULT_FEE)
  const [problem, setProblem] = useState<string | null>(null)
  const [posted, setPosted] = useState<string | null>(null)

  const post = useMutation({
    mutationFn: (payload: SessionPayload) => apiFetch<{ id: string }>("/sessions", { method: "POST", json: payload }),
    onMutate: () => {
      setProblem(null)
      setPosted(null)
    },
    onSuccess: (_, payload) => {
      const when = describeSession(payload)
      setPosted(`Posted ${when.weekday}, ${when.month} ${when.day} at ${when.time}.`)
      setVenue("")
    },
    onError: (error) => setProblem(sessionProblem(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  })

  // What members will read on the home card, as the admin types.
  const cents = feeToCents(fee)
  const preview =
    /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(startTime) ? describeSession({ date, startTime, feeCents: cents ?? 0 }) : null

  const field =
    "min-h-11 w-full rounded-md bg-background px-3 text-foreground ring-1 ring-rule placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <section aria-labelledby={POST_SESSION_ID} className="mt-16 scroll-mt-24">
      <h2 id={POST_SESSION_ID} className="display text-3xl uppercase text-foreground md:text-4xl">
        Post a session
      </h2>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        Members see it on their home page and can answer straight away. Past ones stay on{" "}
        <Link href="/sessions" className="text-primary underline-offset-4 hover:underline">
          The Sundays
        </Link>
        .
      </p>
      <form
        aria-labelledby={POST_SESSION_ID}
        noValidate
        className="mt-6 grid gap-4 rounded-lg bg-card p-5 ring-1 ring-rule sm:grid-cols-2 md:p-8"
        onSubmit={(e) => {
          e.preventDefault()
          const result = toPayload({ date, startTime, venue, fee })
          if ("problem" in result) {
            setProblem(result.problem)
            setPosted(null)
            return
          }
          post.mutate(result.payload)
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.date} className="label text-muted-foreground">
            Day
          </label>
          <input id={ids.date} type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={`${field} figures`} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.time} className="label text-muted-foreground">
            Starts
          </label>
          <input id={ids.time} type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required step={300} className={`${field} figures`} />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor={ids.venue} className="label text-muted-foreground">
            Venue
          </label>
          <input
            id={ids.venue}
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
            maxLength={VENUE_MAX}
            required
            autoComplete="off"
            placeholder="Eastside Rec Center, courts 1–4"
            className={`${field} font-semibold`}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.fee} className="label text-muted-foreground">
            Fee (0 for free)
          </label>
          <div className="relative">
            <span aria-hidden className="display pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-lg text-muted-foreground">
              $
            </span>
            <input
              id={ids.fee}
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
              required
              className={`${field} figures pl-7`}
            />
          </div>
        </div>

        {/* The fixture as the home card will set it: a check before posting */}
        <div aria-hidden className="flex items-end">
          {preview && (
            <p className="w-full rounded-md border border-dashed border-rule px-3 py-2.5 text-sm text-muted-foreground">
              <span className="label mr-2 text-primary">Reads</span>
              <span className="font-semibold text-foreground">
                {preview.weekday}, {preview.month} {preview.day}
              </span>{" "}
              · {preview.time}
              {cents !== null && ` · ${preview.fee}`}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <button
            type="submit"
            disabled={post.isPending}
            className="min-h-11 rounded-md bg-primary px-6 text-sm font-bold uppercase tracking-[0.12em] text-primary-foreground transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
          >
            {post.isPending ? "Posting…" : "Post session"}
          </button>
          <p role="status" aria-live="polite" className={posted ? "text-sm text-primary" : "text-sm text-live"}>
            {posted ?? problem}
          </p>
        </div>
      </form>
    </section>
  )
}
