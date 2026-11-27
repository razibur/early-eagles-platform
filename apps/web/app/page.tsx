import Link from "next/link"

import { Masthead } from "@/components/editorial/masthead"
import { RevealStack, RevealItem } from "@/components/editorial/reveal"
import { ThisSundayCard } from "@/components/home/this-sunday-card"

// The member home (ADR-0004): the next session first. The sample charts that
// used to follow moved to /insights (P1-034); P1-032 fills the rest.
export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-5 md:px-8 lg:px-12 py-8 md:py-12">
      <RevealStack className="flex flex-col gap-12 md:gap-16">
        <RevealItem as="header">
          <Masthead edition="Match Day · 24.05.26" />
        </RevealItem>

        {/* P1-014: the next session, your answer and your dues */}
        <RevealItem as="section">
          <ThisSundayCard />
        </RevealItem>

        {/* P1-020.1: the notice board, until P1-032 puts the latest notice here */}
        <RevealItem as="div">
          <Link
            href="/announcements"
            className="label inline-flex min-h-11 items-center gap-2 text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Notice board →
          </Link>
        </RevealItem>
      </RevealStack>
    </main>
  )
}
