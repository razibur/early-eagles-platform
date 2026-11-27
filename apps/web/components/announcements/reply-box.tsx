"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useId, useState } from "react"

import { useApiFetch } from "@/components/providers/api-provider"
import { COMMENT_BODY_MAX, FEED_QUERY_KEY, replyProblem } from "@/lib/announcements/feed"

// Reply to a notice (P1-020.2): a "Reply" button opens a short form that sends
// POST /announcements/{id}/comments, then refreshes the board so the reply
// appears in place, in the API's order.

export function ReplyBox({ announcementId, title }: { announcementId: string; title: string }) {
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Reply to ${title}`}
        className="label mt-5 min-h-11 rounded-full px-5 text-foreground ring-1 ring-rule transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Reply
      </button>
    )
  }
  return <ReplyForm announcementId={announcementId} title={title} onDone={() => setOpen(false)} />
}

function ReplyForm({ announcementId, title, onDone }: { announcementId: string; title: string; onDone: () => void }) {
  const apiFetch = useApiFetch()
  const queryClient = useQueryClient()
  const fieldId = useId()
  const [body, setBody] = useState("")
  const [problem, setProblem] = useState<string | null>(null)

  const send = useMutation({
    mutationFn: () => apiFetch<{ id: string }>(`/announcements/${announcementId}/comments`, { method: "POST", json: { body: body.trim() } }),
    onMutate: () => setProblem(null),
    onSuccess: () => onDone(),
    onError: (error) => setProblem(replyProblem(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: FEED_QUERY_KEY }),
  })

  return (
    <form
      aria-label={`Reply to ${title}`}
      className="mt-5 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!body.trim()) {
          setProblem("Write something first.")
          return
        }
        send.mutate()
      }}
    >
      <label htmlFor={fieldId} className="label text-muted-foreground">
        Your reply
      </label>
      <textarea
        id={fieldId}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={COMMENT_BODY_MAX}
        rows={3}
        required
        // The member just tapped Reply, so the field takes focus.
        autoFocus
        className="min-h-24 resize-y rounded-md bg-background p-3 text-sm leading-relaxed text-foreground ring-1 ring-rule focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={send.isPending}
          className="min-h-11 rounded-md bg-primary px-5 text-sm font-bold uppercase tracking-[0.12em] text-primary-foreground transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
        >
          {send.isPending ? "Sending…" : "Send reply"}
        </button>
        <button
          type="button"
          onClick={onDone}
          className="min-h-11 rounded-md px-4 text-sm font-semibold text-muted-foreground ring-1 ring-rule hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Cancel
        </button>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-live">
        {problem}
      </p>
    </form>
  )
}
