import type { Metadata } from "next"

import { AdminGate } from "@/components/admin/admin-gate"
import { NoticeComposer } from "@/components/admin/notice-composer"
import { NotificationsPanel } from "@/components/admin/notifications-panel"
import { PaymentsPanel } from "@/components/admin/payments-panel"
import { RollCallPanel } from "@/components/admin/roll-call-panel"
import { SessionComposer } from "@/components/admin/session-composer"
import { PanelBoundary } from "@/components/ui/panel-boundary"

export const metadata: Metadata = { title: "Club desk — Early Eagles" }

// The admin home (ADR-0004): the roll call for the next session (P1-033.1),
// then the dues desk (P1-017), who gets notifications (P1-036.2), then the
// session form (P1-037.1) and
// the notice composer (P1-033.2). P1-035
// sends admins here after sign-in. Each panel sits in its own PanelBoundary
// (P1-038.1), so one panel's crash leaves the others working.
export default function AdminPage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-12 md:px-8 md:py-16">
      <span className="label label-accent text-primary">Admin</span>
      <h1 className="display mt-6 text-5xl text-foreground md:text-7xl">Club desk</h1>
      <p className="mt-6 max-w-prose text-base leading-relaxed text-muted-foreground">
        See who&apos;s coming this Sunday and who hasn&apos;t answered, then settle dues: check reported Zelle payments, confirm them, or send one back with a reason. See who gets the club&apos;s notifications. Post the next session and notices for the whole club.
      </p>
      <AdminGate>
        <PanelBoundary name="Roll call">
          <RollCallPanel />
        </PanelBoundary>
        <PanelBoundary name="Dues desk">
          <PaymentsPanel />
        </PanelBoundary>
        <PanelBoundary name="Notifications">
          <NotificationsPanel />
        </PanelBoundary>
        <PanelBoundary name="Post a session">
          <SessionComposer />
        </PanelBoundary>
        <PanelBoundary name="Post a notice">
          <NoticeComposer />
        </PanelBoundary>
      </AdminGate>
    </main>
  )
}
