"use client"

import { useInfiniteQuery, useQuery } from "@tanstack/react-query"

import { useApiFetch } from "@/components/providers/api-provider"
import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api/client"
import { canDeleteReply, FEED_QUERY_KEY, feedPath, formatPosted, isAnnouncementPage, replyCount, type Announcement, type AnnouncementPage, type Viewer } from "@/lib/announcements/feed"
import { cn } from "@/lib/utils"

import { DeleteReply } from "./delete-reply"
import { ReplyBox } from "./reply-box"

// The club's notices (P1-020.1), from GET /announcements: newest first, the
// latest one set as the lead, each with its replies underneath. Older notices
// load a page at a time. Members reply under each (P1-020.2) and can delete their
// own replies, admins any (P1-020.3); posting is on /admin (P1-033.2).

export function AnnouncementFeed() {
  const apiFetch = useApiFetch()
  const feed = useInfiniteQuery({
    queryKey: FEED_QUERY_KEY,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }): Promise<AnnouncementPage> => {
      const page = await apiFetch<unknown>(feedPath(pageParam))
      if (!isAnnouncementPage(page)) throw new Error("Unexpected announcements")
      return page
    },
    getNextPageParam: (last) => last.nextCursor,
    retry: false,
  })
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiFetch<Viewer>("/me"), retry: false })

  if (feed.isPending) return <FeedSkeleton />
  if (feed.isError) return <Notice>{problemText(feed.error)}</Notice>

  const notices = feed.data.pages.flatMap((p) => p.items)
  if (notices.length === 0) return <Notice>No notices yet. When an admin posts one, it shows up here.</Notice>

  return (
    <div className="mt-10">
      <ol aria-label="Club notices" className="flex flex-col gap-6 md:gap-8">
        {notices.map((notice, index) => (
          <li key={notice.id}>
            <NoticeArticle notice={notice} lead={index === 0} viewer={me.data} />
          </li>
        ))}
      </ol>

      {feed.hasNextPage && (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            onClick={() => feed.fetchNextPage()}
            disabled={feed.isFetchingNextPage}
            className="label min-h-11 rounded-full px-6 text-foreground ring-1 ring-rule transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            {feed.isFetchingNextPage ? "Loading…" : "Older notices"}
          </button>
        </div>
      )}
      {feed.isFetchNextPageError && <p role="alert" className="mt-4 text-center text-sm text-muted-foreground">Couldn&apos;t load older notices. Try again.</p>}
    </div>
  )
}

function NoticeArticle({ notice, lead, viewer }: { notice: Announcement; lead: boolean; viewer: Viewer | undefined }) {
  const headingId = `notice-${notice.id}`
  return (
    <article aria-labelledby={headingId} className={cn("rounded-lg bg-card ring-1 ring-rule", lead ? "p-6 md:p-10" : "p-5 md:p-8")}>
      <p className="label flex flex-wrap items-center gap-x-3 gap-y-1">
        {lead && <span className="label-accent text-primary">Latest</span>}
        <time dateTime={notice.createdAt} className="text-muted-foreground">
          {formatPosted(notice.createdAt)}
        </time>
      </p>
      <h2 id={headingId} className={cn("display mt-4 break-words text-foreground", lead ? "text-4xl md:text-6xl" : "text-2xl md:text-3xl")}>
        {notice.title}
      </h2>
      <p className={cn("mt-4 max-w-prose whitespace-pre-line break-words leading-relaxed text-foreground/90", lead ? "text-lg" : "text-base")}>{notice.body}</p>
      <p className="mt-5 text-sm text-muted-foreground">
        — <Name name={notice.authorName} />
      </p>

      {notice.comments.length > 0 && (
        <section aria-label={`Replies to ${notice.title}`} className="mt-6 border-t border-rule pt-5">
          <h3 className="label text-muted-foreground">{replyCount(notice.comments.length)}</h3>
          <ul className="mt-3 flex flex-col gap-4 border-l-2 border-rule pl-4">
            {notice.comments.map((comment) => (
              <li key={comment.id}>
                <p className="text-sm">
                  <span className="font-semibold">
                    <Name name={comment.authorName} />
                  </span>
                  <time dateTime={comment.createdAt} className="ml-2 text-xs text-muted-foreground">
                    {formatPosted(comment.createdAt)}
                  </time>
                </p>
                <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">{comment.body}</p>
                {canDeleteReply(viewer, comment) && (
                  <DeleteReply announcementId={notice.id} commentId={comment.id} author={comment.authorName ?? "a former member"} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ReplyBox announcementId={notice.id} title={notice.title} />
    </article>
  )
}

function Name({ name }: { name: string | null }) {
  return name === null ? <span className="italic">Former member</span> : <>{name}</>
}

// Drawn as the feed is (P1-025.2): the lead notice's big card, then a smaller
// one, at the feed's own padding and gaps, so the notices land in place.
function FeedSkeleton() {
  return (
    <Skeleton label="Loading notices" className="mt-10">
      <span className="flex flex-col gap-6 md:gap-8">
        <span className="block rounded-lg bg-card p-6 ring-1 ring-rule md:p-10">
          <SkeletonBlock className="h-3 w-32" />
          <SkeletonBlock className="mt-4 h-10 w-3/4 md:h-14" />
          <SkeletonBlock className="mt-5 h-4 w-full max-w-prose" />
          <SkeletonBlock className="mt-2 h-4 w-5/6 max-w-prose" />
          <SkeletonBlock className="mt-6 h-3 w-28" />
        </span>
        <span className="block rounded-lg bg-card p-5 ring-1 ring-rule md:p-8">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="mt-4 h-7 w-1/2" />
          <SkeletonBlock className="mt-4 h-4 w-full max-w-prose" />
        </span>
      </span>
    </Skeleton>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="mt-10 rounded-lg bg-card p-5 text-muted-foreground ring-1 ring-rule md:p-8">{children}</p>
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in to read the club's notices."
    if (error.status === 403) return "You're not on this club's roster yet. Your club's admin adds you."
    if (error.status === 400 || error.status === 404) return "Notices aren't open at this address yet."
  }
  return "Couldn't reach the club right now."
}
