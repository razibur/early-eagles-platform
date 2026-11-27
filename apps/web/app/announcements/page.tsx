import type { Metadata } from "next"

import { AnnouncementFeed } from "@/components/announcements/announcement-feed"

export const metadata: Metadata = { title: "Notices — Early Eagles" }

// The club's notice board (P1-020): what the admins have posted, newest first,
// with members' replies (P1-020.1, P1-020.2).
export default function AnnouncementsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-12 md:px-8 md:py-16">
      <span className="label label-accent text-primary">Notice board</span>
      <h1 className="display mt-6 text-5xl text-foreground md:text-7xl">From the club</h1>
      <p className="mt-6 max-w-prose text-base leading-relaxed text-muted-foreground">
        What the admins have posted, newest first, and what members said back. Tap Reply to add yours.
      </p>
      <AnnouncementFeed />
    </main>
  )
}
