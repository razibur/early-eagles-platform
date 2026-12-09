import { ApiError } from "@/lib/api/client"

// The club's notices (P1-020.1), as GET /announcements returns them (P1-013):
// newest first, keyset paged, each with its replies oldest first. Pure helpers
// so the shape check and date wording are testable without a browser.

export type AnnouncementComment = {
  id: string
  authorClerkUserId: string
  /** null when Clerk has no name, or the author left the club. */
  authorName: string | null
  body: string
  createdAt: string
}

export type Announcement = {
  id: string
  title: string
  body: string
  authorClerkUserId: string
  authorName: string | null
  createdAt: string
  comments: AnnouncementComment[]
}

export type AnnouncementPage = {
  items: Announcement[]
  /** null on the last page. */
  nextCursor: string | null
}

/** One cache entry for every loaded page; replies and new notices refresh it. */
export const FEED_QUERY_KEY = ["announcements"] as const

/** The API's limit on a reply (AnnouncementComment.BodyMaxLength). */
export const COMMENT_BODY_MAX = 2000

/** The API's limits on a notice (Announcement.TitleMaxLength / BodyMaxLength). */
export const NOTICE_TITLE_MAX = 200
export const NOTICE_BODY_MAX = 5000

/** Page size the feed asks for; the API allows 1 to 50. */
export const FEED_PAGE_SIZE = 10

/**
 * The newest notice alone, for the home page (P1-032.1). Under FEED_QUERY_KEY,
 * so a new notice or reply that refreshes the board refreshes this too.
 */
export const LATEST_QUERY_KEY = [...FEED_QUERY_KEY, "latest"] as const
export const LATEST_PATH = "/announcements?limit=1"

export function feedPath(cursor: string | null): `/${string}` {
  const query = new URLSearchParams({ limit: String(FEED_PAGE_SIZE) })
  if (cursor) query.set("cursor", cursor)
  return `/announcements?${query}`
}

export function isAnnouncementPage(value: unknown): value is AnnouncementPage {
  if (typeof value !== "object" || value === null) return false
  const page = value as Record<string, unknown>
  return (
    Array.isArray(page.items) &&
    (page.nextCursor === null || typeof page.nextCursor === "string") &&
    page.items.every(
      (a) =>
        typeof a === "object" &&
        a !== null &&
        typeof a.id === "string" &&
        typeof a.title === "string" &&
        typeof a.body === "string" &&
        typeof a.createdAt === "string" &&
        Array.isArray(a.comments),
    )
  )
}

/**
 * When something was posted: "Today, 8:15 PM", "Yesterday, 9:02 AM",
 * "Sun, Nov 22, 7:30 PM", with the year only when it isn't this year's.
 * Read in `timeZone`, the device's own when not given.
 */
export function formatPosted(iso: string, now: Date = new Date(), timeZone?: string): string {
  const posted = new Date(iso)
  const time = posted.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })
  const [postedDay, today] = [calendarDay(posted, timeZone), calendarDay(now, timeZone)]
  const days = Math.round((today.ordinal - postedDay.ordinal) / 86_400_000)
  if (days === 0) return `Today, ${time}`
  if (days === 1) return `Yesterday, ${time}`
  const date = posted.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: postedDay.year === today.year ? undefined : "numeric",
    timeZone,
  })
  return `${date}, ${time}`
}

/** The calendar date an instant falls on in a time zone, as a UTC-midnight timestamp for day arithmetic. */
function calendarDay(instant: Date, timeZone?: string): { year: number; ordinal: number } {
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", timeZone }).formatToParts(instant)
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  return { year: part("year"), ordinal: Date.UTC(part("year"), part("month") - 1, part("day")) }
}

export function replyCount(count: number): string {
  return count === 1 ? "1 reply" : `${count} replies`
}

/** Why a reply wasn't sent, in words a member can act on. */
export function replyProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return `Replies can't be blank or longer than ${COMMENT_BODY_MAX.toLocaleString("en-US")} characters.`
    if (error.status === 401) return "Sign in again to reply."
    if (error.status === 403) return "Only the club's members can reply."
    if (error.status === 404) return "That notice is gone. The board has been refreshed."
  }
  return "Couldn't send your reply. Try again."
}

/** Who the board is shown to, from GET /me. */
export type Viewer = { userId: string; tenantRole: "tenant-admin" | "member" | null }

/** The API lets the author, or any admin of the club, delete a reply. */
export function canDeleteReply(viewer: Viewer | undefined, comment: Pick<AnnouncementComment, "authorClerkUserId">): boolean {
  if (!viewer) return false
  return viewer.tenantRole === "tenant-admin" || viewer.userId === comment.authorClerkUserId
}

/** Why a reply wasn't deleted. */
export function deleteProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in again to delete."
    if (error.status === 403) return "Only the author or an admin can delete this reply."
    if (error.status === 404) return "That reply is already gone."
  }
  return "Couldn't delete the reply. Try again."
}

/** Why a notice wasn't posted. */
export function postProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400)
      return `A notice needs a title (up to ${NOTICE_TITLE_MAX} characters) and a message (up to ${NOTICE_BODY_MAX.toLocaleString("en-US")}).`
    if (error.status === 401) return "Sign in again to post."
    if (error.status === 403) return "Only the club's admins can post notices."
    if (error.status === 404) return "Notices aren't open at this address yet."
  }
  return "Couldn't post the notice. Try again."
}
