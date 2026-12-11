"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useState } from "react"

import { primaryButton, SessionFields } from "@/components/admin/session-fields"
import { useApiFetch } from "@/components/providers/api-provider"
import { describeSession } from "@/lib/sessions/next-session"
import { comingSunday, DEFAULT_FEE, DEFAULT_START, sessionProblem, toPayload, type SessionFormValues, type SessionPayload } from "@/lib/sessions/session-form"

// The admin's session form on /admin (P1-037.1): day, start time, venue and
// fee, sent to POST /sessions (P1-006). Every session view (home card, roll
// call, /sessions) shares the "sessions" key prefix, so one invalidation
// brings the new Sunday onto all of them.

export const POST_SESSION_ID = "post-session"

export function SessionComposer() {
  const apiFetch = useApiFetch()
  const queryClient = useQueryClient()
  const [values, setValues] = useState<SessionFormValues>(() => ({ date: comingSunday(new Date()), startTime: DEFAULT_START, venue: "", fee: DEFAULT_FEE }))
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
      setValues((v) => ({ ...v, venue: "" }))
    },
    onError: (error) => setProblem(sessionProblem(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  })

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
          const result = toPayload(values)
          if ("problem" in result) {
            setProblem(result.problem)
            setPosted(null)
            return
          }
          post.mutate(result.payload)
        }}
      >
        <SessionFields values={values} onChange={setValues} />
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <button type="submit" disabled={post.isPending} className={primaryButton}>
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
