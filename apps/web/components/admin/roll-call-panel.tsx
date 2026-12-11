"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { LedgerSkeleton } from "@/components/admin/ledger-skeleton"
import { POST_SESSION_ID } from "@/components/admin/session-composer"
import { primaryButton, SessionFields } from "@/components/admin/session-fields"
import { useApiFetch } from "@/components/providers/api-provider"
import { ApiError } from "@/lib/api/client"
import { fetchNextSession, NEXT_SESSION_KEY } from "@/lib/sessions/fetch-next"
import { describeSession, type RsvpAnswer, type SessionSummary } from "@/lib/sessions/next-session"
import { editProblem, fromSession, toPayload, type SessionFormValues, type SessionPayload } from "@/lib/sessions/session-form"
import { cn } from "@/lib/utils"

// The admin's roll call for the next session (P1-033.1): every member against
// it, so the admin sees who's in and who to chase before Sunday. Reads
// GET /sessions/{id}/rsvps (P1-007.2), admin only, which lists every current
// member by name (unnamed last) with their answer, or null for no answer yet.
// The session line carries an Edit button (P1-037.2) that opens the session
// form in place and saves with PUT /sessions/{id}, and a Call off button
// (P1-037.3) that asks first, then sends POST /sessions/{id}/cancel.

export type RsvpGridRow = {
  clerkUserId: string
  displayName: string | null
  imageUrl: string | null
  response: RsvpAnswer | null
}

const rsvpsKey = (sessionId: string) => ["sessions", sessionId, "rsvps"] as const

/** The roll call's groups, in the order the admin reads them: who to chase first. */
export function groupRollCall(rows: RsvpGridRow[]) {
  return {
    unanswered: rows.filter((r) => r.response === null),
    yes: rows.filter((r) => r.response === "Yes"),
    maybe: rows.filter((r) => r.response === "Maybe"),
    no: rows.filter((r) => r.response === "No"),
  }
}

export function RollCallPanel() {
  const apiFetch = useApiFetch()
  const next = useQuery({ queryKey: NEXT_SESSION_KEY, queryFn: () => fetchNextSession(apiFetch), retry: false })
  // Held here, not in the editor: after a 404 or 409 the refetch can replace
  // the grid (the session is gone or called off), and the reason must stay.
  const [flash, setFlash] = useState<{ text: string; ok: boolean } | null>(null)

  return (
    <section aria-labelledby="roll-call" className="mt-10">
      <h2 id="roll-call" className="display text-3xl uppercase text-foreground md:text-4xl">
        Roll call
      </h2>
      <p role="status" aria-live="polite" className={cn("text-sm empty:hidden", flash?.ok ? "text-primary" : "text-live", flash && "mt-3")}>
        {flash?.text}
      </p>
      {next.isPending ? (
        <LedgerSkeleton label="Loading the roll call" groups="chips" />
      ) : next.isError ? (
        <Notice>{problemText(next.error)}</Notice>
      ) : next.data === null ? (
        <Notice>
          No session on the board this week or next.{" "}
          <a href={`#${POST_SESSION_ID}`} className="text-primary underline-offset-4 hover:underline">
            Post one below
          </a>
          .
        </Notice>
      ) : next.data.status === "Cancelled" ? (
        <Notice>{line(next.data)}: called off. Nobody to chase.</Notice>
      ) : (
        <Grid key={next.data.id} session={next.data} onFlash={setFlash} />
      )}
    </section>
  )
}

function Grid({ session, onFlash }: { session: SessionSummary; onFlash: (flash: { text: string; ok: boolean } | null) => void }) {
  const apiFetch = useApiFetch()
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view")
  const rows = useQuery({
    queryKey: rsvpsKey(session.id),
    queryFn: async () => {
      const grid = await apiFetch<unknown>(`/sessions/${session.id}/rsvps`)
      if (!Array.isArray(grid)) throw new Error("Unexpected roll call")
      return grid as RsvpGridRow[]
    },
    retry: false,
  })

  if (rows.isPending) return <LedgerSkeleton label="Loading the roll call" groups="chips" />
  if (rows.isError) return <Notice>{problemText(rows.error)}</Notice>

  const groups = groupRollCall(rows.data)

  return (
    <div className="mt-6 overflow-hidden rounded-lg bg-card ring-1 ring-rule">
      <dl className="grid grid-cols-2 gap-px bg-rule sm:grid-cols-4">
        <Figure label="In" value={groups.yes.length} tone="text-primary" />
        <Figure label="Maybe" value={groups.maybe.length} />
        <Figure label="Out" value={groups.no.length} />
        <Figure label="No answer" value={groups.unanswered.length} tone={groups.unanswered.length ? "text-shuttle" : "text-foreground"} />
      </dl>
      {mode === "edit" ? (
        <SessionEditor session={session} onFlash={onFlash} onClose={() => setMode("view")} />
      ) : mode === "confirm" ? (
        <CallOff session={session} onFlash={onFlash} onClose={() => setMode("view")} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-rule px-5 py-2 md:px-6">
          <p className="min-w-0 py-1 text-sm text-muted-foreground">{line(session)}</p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => {
                onFlash(null)
                setMode("edit")
              }}
              className="label min-h-11 rounded-md px-3 text-primary ring-1 ring-rule transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Edit<span className="sr-only"> this session</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onFlash(null)
                setMode("confirm")
              }}
              className="label min-h-11 rounded-md px-3 text-live ring-1 ring-rule transition-colors hover:bg-live/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Call off<span className="sr-only"> this session</span>
            </button>
          </div>
        </div>
      )}

      {rows.data.length === 0 ? (
        <p className="border-t border-rule px-5 py-8 text-center font-semibold text-foreground md:px-6">No members on the roster yet.</p>
      ) : (
        <>
          <Group title="No answer yet" hint="Worth a nudge before Sunday." rows={groups.unanswered} emphasis />
          <Group title="In" hint="Said yes." rows={groups.yes} />
          <Group title="Maybe" hint="Not sure yet." rows={groups.maybe} />
          <Group title="Out" hint="Can't make it." rows={groups.no} />
        </>
      )}
    </div>
  )
}

// The next session's details, changed in place (P1-037.2). Sends every field,
// fee included, so the API never falls back to keeping an old value.
function SessionEditor({ session, onFlash, onClose }: { session: SessionSummary; onFlash: (flash: { text: string; ok: boolean } | null) => void; onClose: () => void }) {
  const apiFetch = useApiFetch()
  const queryClient = useQueryClient()
  const [values, setValues] = useState<SessionFormValues>(() => fromSession(session))
  const [problem, setProblem] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (payload: SessionPayload) => apiFetch<void>(`/sessions/${session.id}`, { method: "PUT", json: payload }),
    onMutate: () => setProblem(null),
    onSuccess: () => {
      onFlash({ text: "Saved. Members see the new details.", ok: true })
      onClose()
    },
    onError: (error) => {
      if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
        onFlash({ text: editProblem(error), ok: false })
        onClose()
      } else setProblem(editProblem(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  })

  return (
    <form
      aria-label="Edit the session"
      noValidate
      className="grid gap-4 border-t border-rule bg-background/40 px-5 py-5 sm:grid-cols-2 md:px-6"
      onSubmit={(e) => {
        e.preventDefault()
        const result = toPayload(values)
        if ("problem" in result) return setProblem(result.problem)
        save.mutate(result.payload)
      }}
    >
      <SessionFields values={values} onChange={setValues} />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={save.isPending} className={primaryButton}>
          {save.isPending ? "Saving…" : "Save changes"}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={save.isPending}
          className="min-h-11 rounded-md px-4 text-sm font-semibold text-muted-foreground ring-1 ring-rule hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Close
        </button>
        <p role="alert" className="text-sm text-live empty:hidden">
          {problem}
        </p>
      </div>
    </form>
  )
}

// Calling the next session off (P1-037.3). The API has no way back: a
// called-off session can't be edited or restored, only replaced by a new one,
// so the admin confirms first and "Keep it" holds the focus.
function CallOff({ session, onFlash, onClose }: { session: SessionSummary; onFlash: (flash: { text: string; ok: boolean } | null) => void; onClose: () => void }) {
  const apiFetch = useApiFetch()
  const queryClient = useQueryClient()
  const keep = useRef<HTMLButtonElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const when = describeSession(session)
  const day = `${when.weekday}, ${when.month} ${when.day}`

  useEffect(() => keep.current?.focus(), [])

  const callOff = useMutation({
    mutationFn: () => apiFetch<void>(`/sessions/${session.id}/cancel`, { method: "POST" }),
    onMutate: () => setProblem(null),
    onSuccess: () => {
      onFlash({ text: `Called off ${day}. Members see it on their home page; post a notice below to say why.`, ok: true })
      onClose()
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 404) {
        onFlash({ text: "This session is no longer on the board. The roll call has been refreshed.", ok: false })
        onClose()
      } else setProblem(callOffProblem(error))
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  })

  return (
    <div role="group" aria-label="Call off the session" className="border-t border-live/40 bg-live/5 px-5 py-5 md:px-6">
      <p className="font-semibold text-foreground">Call off {day}?</p>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Everyone sees it as called off and answers close. It can&apos;t be brought back: if plans change, post a new session.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => callOff.mutate()}
          disabled={callOff.isPending}
          className="min-h-11 rounded-md bg-live px-5 text-sm font-bold uppercase tracking-[0.12em] text-primary-foreground transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
        >
          {callOff.isPending ? "Calling off…" : "Yes, call it off"}
        </button>
        <button
          ref={keep}
          type="button"
          onClick={onClose}
          disabled={callOff.isPending}
          className="min-h-11 rounded-md px-4 text-sm font-semibold text-foreground ring-1 ring-rule hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Keep it
        </button>
        <p role="alert" className="text-sm text-live empty:hidden">
          {problem}
        </p>
      </div>
    </div>
  )
}

function callOffProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in again to call it off."
    if (error.status === 403) return "Only the club's admins can call off a session."
  }
  return "Couldn't call it off. Try again."
}

function Group({ title, hint, rows, emphasis = false }: { title: string; hint: string; rows: RsvpGridRow[]; emphasis?: boolean }) {
  if (rows.length === 0) return null
  return (
    <section aria-label={title} className="border-t border-rule px-5 py-4 md:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="label flex items-center gap-2 text-foreground">
          {emphasis && <span aria-hidden className="h-3 w-1 rounded-full bg-shuttle" />}
          {title} <span className="figures text-muted-foreground">· {rows.length}</span>
        </h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {rows.map((r) => (
          <li
            key={r.clerkUserId}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm ring-1",
              emphasis ? "bg-shuttle/10 font-semibold text-foreground ring-shuttle/40" : "bg-background text-foreground ring-rule",
              r.displayName === null && "italic text-muted-foreground",
            )}
          >
            {r.displayName ?? "Unnamed member"}
          </li>
        ))}
      </ul>
    </section>
  )
}

function line(session: SessionSummary): string {
  const when = describeSession(session)
  return `${when.weekday}, ${when.month} ${when.day} · ${when.time} · ${session.venue}`
}

function Figure({ label, value, tone = "text-foreground" }: { label: string; value: number; tone?: string }) {
  return (
    <div className="flex flex-col gap-1 bg-card px-5 py-4 md:px-6">
      <dt className="label text-muted-foreground">{label}</dt>
      <dd className={cn("display figures text-4xl", tone)}>{value}</dd>
    </div>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="mt-6 rounded-lg bg-card p-5 text-muted-foreground ring-1 ring-rule md:p-8">{children}</p>
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in as a club admin to use this page."
    if (error.status === 403) return "This page is for the club's admins."
    if (error.status === 400 || error.status === 404) return "Sessions aren't open at this address yet."
  }
  return "Couldn't reach the club right now."
}
