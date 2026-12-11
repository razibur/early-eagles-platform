import { EditionDate } from "@/components/editorial/edition-date"
import { Masthead } from "@/components/editorial/masthead"
import { RevealStack, RevealItem } from "@/components/editorial/reveal"
import { LatestNotice } from "@/components/home/latest-notice"
import { ThisSundayCard } from "@/components/home/this-sunday-card"
import { YourDues } from "@/components/home/your-dues"
import { YourYear } from "@/components/home/your-year"
import { PanelBoundary } from "@/components/ui/panel-boundary"

// The member home (ADR-0004): the next session first. The sample charts that
// used to follow moved to /insights (P1-034); P1-032 fills the rest: the
// latest notice (P1-032.1), your year (P1-032.2) and your dues (P1-032.4).
// Each card sits in its own PanelBoundary (P1-038.1): one crash, one card.
export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-5 md:px-8 lg:px-12 py-8 md:py-12">
      <RevealStack className="flex flex-col gap-12 md:gap-16">
        <RevealItem as="header">
          <Masthead edition={<EditionDate />} />
        </RevealItem>

        {/* P1-014: the next session, your answer and your dues */}
        <RevealItem as="section">
          <PanelBoundary name="This Sunday">
            <ThisSundayCard />
          </PanelBoundary>
        </RevealItem>

        {/* P1-032.4: what you still owe, Sunday by Sunday */}
        <RevealItem as="div">
          <PanelBoundary name="Your dues">
            <YourDues />
          </PanelBoundary>
        </RevealItem>

        {/* P1-032.2: your place, Sundays played and times paid this year */}
        <RevealItem as="div">
          <PanelBoundary name="Your year">
            <YourYear />
          </PanelBoundary>
        </RevealItem>

        {/* P1-032.1: the newest notice, linking to the board */}
        <RevealItem as="div">
          <PanelBoundary name="Latest notice">
            <LatestNotice />
          </PanelBoundary>
        </RevealItem>
      </RevealStack>
    </main>
  )
}
