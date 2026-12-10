"use client"

import { useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { canReport, dot, ReportForm } from "@/components/home/dues-strip"
import { useApiFetch } from "@/components/providers/api-provider"
import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api/client"
import { dueSummary, fetchMyDues, formatDueDate, MY_DUES_KEY, type DuePayment, type DueSession } from "@/lib/payments/dues"
import { formatDollars } from "@/lib/sessions/next-session"
import { cn } from "@/lib/utils"

// Your dues on the member home (P1-032.4, ADR-0004), from GET /me/dues: "All
// square", or the total and each Sunday still to settle, oldest first. A Sunday
// with nothing reported, or sent back, can be reported from here with the same
// form as the "This Sunday" card's dues strip.

export function YourDues() {
  const apiFetch = useApiFetch()
  const dues = useQuery({ queryKey: MY_DUES_KEY, queryFn: () => fetchMyDues(apiFetch), retry: false })

  return (
    <section aria-labelledby="your-dues-label" className="rounded-lg bg-card ring-1 ring-rule">
      <div className="p-5 md:p-8">
        <h2 id="your-dues-label" className="label label-accent text-primary">
          Your dues
        </h2>

        {dues.isPending ? (
          <Skeleton label="Loading your dues" className="mt-5">
            <SkeletonBlock className="h-16 w-full" />
          </Skeleton>
        ) : dues.isError ? (
          <p className="mt-5 text-muted-foreground">{problemText(dues.error)}</p>
        ) : dues.data.sessions.length === 0 ? (
          <div className="mt-5 flex items-center gap-3">
            <span aria-hidden className="size-2.5 rounded-full bg-primary" />
            <div>
              <p className="display text-3xl text-foreground md:text-4xl">All square</p>
              <p className="text-sm text-muted-foreground">Nothing owed for the Sundays you&apos;ve played.</p>
            </div>
          </div>
        ) : (
          <div className="mt-5">
            <p className="display figures text-5xl text-foreground md:text-6xl">{formatDollars(dues.data.totalCents)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{dueSummary(dues.data.sessions)}</p>
          </div>
        )}
      </div>

      {dues.data && dues.data.sessions.length > 0 && (
        <ul aria-label="Sundays to settle" className="divide-y divide-rule border-t border-rule">
          {dues.data.sessions.map((due) => (
            <DueRow key={due.sessionId} due={due} />
          ))}
        </ul>
      )}
    </section>
  )
}

function DueRow({ due }: { due: DueSession }) {
  const [open, setOpen] = useState(false)
  const status = due.payment?.status
  const amount = formatDollars(due.amountCents)
  const when = formatDueDate(due.date)

  return (
    <li aria-label={when} className="p-5 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", dot(status))} />
          <div className="min-w-0">
            <span className="label text-muted-foreground">
              {when} · {amount}
            </span>
            <p className="font-semibold text-foreground">{headline(status)}</p>
          </div>
        </div>
        {canReport(status) && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`${status === "Rejected" ? "Report again" : "I've paid"} for ${when}`}
            className="min-h-11 rounded-md px-4 text-sm font-bold uppercase tracking-[0.12em] text-foreground ring-1 ring-rule transition-shadow hover:ring-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {status === "Rejected" ? "Report again" : "I've paid"}
          </button>
        )}
      </div>

      {status === "Rejected" && due.payment?.rejectionReason && (
        <p className="mt-3 border-l-2 border-live pl-3 text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">Not confirmed: </span>
          {due.payment.rejectionReason}
        </p>
      )}

      {open && canReport(status) && <ReportForm sessionId={due.sessionId} amount={amount} queryKey={MY_DUES_KEY} onDone={() => setOpen(false)} />}
    </li>
  )
}

function headline(status: DuePayment["status"] | undefined) {
  if (status === "Reported") return "Reported, waiting for your admin to confirm."
  if (status === "Rejected") return "Your report wasn't confirmed."
  return "Not paid yet."
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in to see your dues."
    if (error.status === 403) return "You're not on this club's roster yet. Your club's admin adds you."
    if (error.status === 400 || error.status === 404) return "Dues aren't open at this address yet."
  }
  return "Couldn't reach the club right now."
}
