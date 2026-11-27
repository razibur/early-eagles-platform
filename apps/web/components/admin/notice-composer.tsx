"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useId, useState } from "react"

import { useApiFetch } from "@/components/providers/api-provider"
import { FEED_QUERY_KEY, NOTICE_BODY_MAX, NOTICE_TITLE_MAX, postProblem } from "@/lib/announcements/feed"

// The admin's notice composer on /admin (P1-033.2): a title and a message,
// sent to POST /announcements (P1-012). The board's cache is refreshed so the
// notice is at the top of /announcements straight away.

export function NoticeComposer() {
  const apiFetch = useApiFetch()
  const queryClient = useQueryClient()
  const titleId = useId()
  const bodyId = useId()
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const [posted, setPosted] = useState<string | null>(null)

  const post = useMutation({
    mutationFn: () => apiFetch<{ id: string }>("/announcements", { method: "POST", json: { title: title.trim(), body: body.trim() } }),
    onMutate: () => {
      setProblem(null)
      setPosted(null)
    },
    onSuccess: () => {
      setPosted(title.trim())
      setTitle("")
      setBody("")
    },
    onError: (error) => setProblem(postProblem(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: FEED_QUERY_KEY }),
  })

  const field =
    "rounded-md bg-background px-3 text-foreground ring-1 ring-rule placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <section aria-labelledby="post-notice" className="mt-16">
      <h2 id="post-notice" className="display text-3xl uppercase text-foreground md:text-4xl">
        Post a notice
      </h2>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        Every member sees it at the top of the{" "}
        <Link href="/announcements" className="text-primary underline-offset-4 hover:underline">
          notice board
        </Link>{" "}
        and can reply.
      </p>
      <form
        aria-labelledby="post-notice"
        className="mt-6 flex flex-col gap-4 rounded-lg bg-card p-5 ring-1 ring-rule md:p-8"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim() || !body.trim()) {
            setProblem("Give the notice a title and a message.")
            setPosted(null)
            return
          }
          post.mutate()
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={titleId} className="label text-muted-foreground">
            Title
          </label>
          <input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={NOTICE_TITLE_MAX}
            required
            autoComplete="off"
            placeholder="Court 3 is closed this Sunday"
            className={`${field} min-h-11 font-semibold`}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={bodyId} className="label text-muted-foreground">
            Message
          </label>
          <textarea
            id={bodyId}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={NOTICE_BODY_MAX}
            rows={5}
            required
            className={`${field} min-h-32 resize-y py-3 text-sm leading-relaxed`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={post.isPending}
            className="min-h-11 rounded-md bg-primary px-6 text-sm font-bold uppercase tracking-[0.12em] text-primary-foreground transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70"
          >
            {post.isPending ? "Posting…" : "Post notice"}
          </button>
          <p role="status" aria-live="polite" className={posted ? "text-sm text-primary" : "text-sm text-live"}>
            {posted ? `Posted “${posted}”.` : problem}
          </p>
        </div>
      </form>
    </section>
  )
}
