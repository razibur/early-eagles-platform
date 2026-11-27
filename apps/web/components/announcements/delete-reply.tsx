"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { useApiFetch } from "@/components/providers/api-provider"
import { deleteProblem, FEED_QUERY_KEY } from "@/lib/announcements/feed"

// Delete a reply (P1-020.3): shown on your own replies, and on every reply to
// an admin. One tap asks, a second deletes with
// DELETE /announcements/{id}/comments/{commentId}, then the board refetches.

export function DeleteReply({ announcementId, commentId, author }: { announcementId: string; commentId: string; author: string }) {
  const apiFetch = useApiFetch()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const remove = useMutation({
    mutationFn: () => apiFetch<void>(`/announcements/${announcementId}/comments/${commentId}`, { method: "DELETE" }),
    onMutate: () => setProblem(null),
    onError: (error) => setProblem(deleteProblem(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: FEED_QUERY_KEY }),
  })

  const small =
    "min-h-11 px-2 text-xs font-semibold uppercase tracking-[0.12em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60"

  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      {asking ? (
        <>
          <span className="text-xs text-muted-foreground">Delete this reply?</span>
          <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} className={`${small} text-live hover:underline`}>
            {remove.isPending ? "Deleting…" : "Delete"}
          </button>
          <button type="button" onClick={() => setAsking(false)} disabled={remove.isPending} className={`${small} text-muted-foreground hover:text-foreground`}>
            Keep
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)} aria-label={`Delete reply from ${author}`} className={`${small} text-muted-foreground hover:text-live`}>
          Delete
        </button>
      )}
      {problem && (
        <span role="alert" className="basis-full text-xs text-live">
          {problem}
        </span>
      )}
    </span>
  )
}
