"use client"

import { useQueryClient } from "@tanstack/react-query"
import { catchError, type ErrorInfo } from "next/error"

// One card's crash stays in that card (P1-038.1). Every card already turns
// API refusals into words; this catches what slips through, a render error
// on an answer it didn't expect, so the rest of the page keeps working.
// Built on Next 16's catchError, which leaves redirect() / notFound() alone
// and clears itself on client navigation.

function Fallback({ name }: { name: string }, { reset }: ErrorInfo) {
  return <PanelFallback name={name} reset={reset} />
}

function PanelFallback({ name, reset }: { name: string; reset: () => void }) {
  const queryClient = useQueryClient()
  return (
    <div role="alert" className="rounded-lg border border-dashed border-live/50 bg-card p-5 md:p-8">
      <p className="label label-accent text-live">{name}</p>
      <p className="mt-3 text-foreground">This part of the page couldn&apos;t load. The rest of the page still works.</p>
      <button
        type="button"
        onClick={() => {
          // The crashed card's queries went inactive when it unmounted; drop
          // them so it fetches afresh instead of re-rendering the bad answer.
          queryClient.removeQueries({ type: "inactive" })
          reset()
        }}
        className="label mt-4 min-h-11 rounded-md px-4 text-primary ring-1 ring-rule transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Try again
      </button>
    </div>
  )
}

/** Wrap a card: `<PanelBoundary name="Roll call"><RollCallPanel /></PanelBoundary>`. */
export const PanelBoundary = catchError(Fallback)
