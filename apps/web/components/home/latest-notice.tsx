"use client"

import { useQuery } from "@tanstack/react-query"
import Link from "next/link"

import { useApiFetch } from "@/components/providers/api-provider"
import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api/client"
import { formatPosted, isAnnouncementPage, LATEST_PATH, LATEST_QUERY_KEY, replyCount, type Announcement } from "@/lib/announcements/feed"

// The newest notice on the member home (P1-032.1, ADR-0004), read-only, from
// GET /announcements?limit=1. The body is cut to a few lines; the board has the
// rest, the replies and the reply box. The link to the board is there in
// every state, so the board is always one tap away.

export function LatestNotice() {
  const apiFetch = useApiFetch()
  const latest = useQuery({
    queryKey: LATEST_QUERY_KEY,
    queryFn: async (): Promise<Announcement | null> => {
      const page = await apiFetch<unknown>(LATEST_PATH)
      if (!isAnnouncementPage(page)) throw new Error("Unexpected announcements")
      return page.items[0] ?? null
    },
    retry: false,
  })

  return (
    <section aria-labelledby="latest-notice-label" className="rounded-lg bg-card p-5 ring-1 ring-rule md:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="latest-notice-label" className="label label-accent text-primary">
          From the club
        </h2>
        {latest.data && (
          <time dateTime={latest.data.createdAt} className="label text-muted-foreground">
            {formatPosted(latest.data.createdAt)}
          </time>
        )}
      </div>

      {latest.isPending ? (
        <Skeleton label="Loading the latest notice" className="mt-5">
          <SkeletonBlock className="h-24 w-full" />
        </Skeleton>
      ) : latest.isError ? (
        <p className="mt-5 text-muted-foreground">{problemText(latest.error)}</p>
      ) : latest.data === null ? (
        <p className="mt-5 text-muted-foreground">No notices yet. When an admin posts one, it shows up here.</p>
      ) : (
        <>
          <p className="display mt-5 break-words text-3xl text-foreground md:text-4xl">{latest.data.title}</p>
          <p className="mt-3 line-clamp-3 max-w-prose whitespace-pre-line break-words leading-relaxed text-foreground/90">{latest.data.body}</p>
          <p className="mt-4 text-sm text-muted-foreground">
            — {latest.data.authorName ?? <span className="italic">Former member</span>}
            {latest.data.comments.length > 0 && <span> · {replyCount(latest.data.comments.length)}</span>}
          </p>
        </>
      )}

      <Link
        href="/announcements"
        className="label mt-6 inline-flex min-h-11 items-center gap-2 text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Notice board →
      </Link>
    </section>
  )
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in to read the club's notices."
    if (error.status === 403) return "You're not on this club's roster yet. Your club's admin adds you."
    if (error.status === 400 || error.status === 404) return "Notices aren't open at this address yet."
  }
  return "Couldn't reach the club right now."
}
