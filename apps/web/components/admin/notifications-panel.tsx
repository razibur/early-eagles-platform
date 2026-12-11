"use client"

import { useQuery } from "@tanstack/react-query"

import { LedgerSkeleton } from "@/components/admin/ledger-skeleton"
import { useApiFetch } from "@/components/providers/api-provider"
import { ApiError } from "@/lib/api/client"
import { cn } from "@/lib/utils"

// Who hears from the club (P1-036.2): every member, notifications on or off,
// from GET /members/notifications (P1-036.1, admins only). "On" means at
// least one of their browsers is subscribed to push in this club. Off comes
// first, like the roll call's "No answer yet": they're who the admin helps.
// iPhones only allow notifications once the app is on the home screen, so the
// panel says how.

export type NotificationRow = {
  clerkUserId: string
  displayName: string | null
  imageUrl: string | null
  devices: number
}

export const NOTIFICATIONS_KEY = ["members", "notifications"] as const

/** Off first (who to help), then on; each keeps the API's directory order. */
export function groupNotifications(rows: NotificationRow[]) {
  return {
    off: rows.filter((r) => r.devices <= 0),
    on: rows.filter((r) => r.devices > 0),
  }
}

/** "2 devices" after a name when a member has more than one; nothing for one. */
export function devicesNote(devices: number): string | null {
  return devices > 1 ? `${devices} devices` : null
}

export function NotificationsPanel() {
  const apiFetch = useApiFetch()
  const rows = useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: async () => {
      const list = await apiFetch<unknown>("/members/notifications")
      if (!Array.isArray(list)) throw new Error("Unexpected notifications list")
      return list as NotificationRow[]
    },
    retry: false,
  })

  return (
    <section aria-labelledby="notifications" className="mt-10">
      <h2 id="notifications" className="display text-3xl uppercase text-foreground md:text-4xl">
        Notifications
      </h2>
      <p className="mt-2 max-w-prose text-sm text-muted-foreground">Who gets the club&apos;s alerts on their phone or computer.</p>
      {rows.isPending ? (
        <LedgerSkeleton label="Loading notifications" groups="chips" figures={2} />
      ) : rows.isError ? (
        <Notice>{problemText(rows.error)}</Notice>
      ) : rows.data.length === 0 ? (
        <Notice>No members on the roster yet.</Notice>
      ) : (
        <Ledger rows={rows.data} />
      )}
    </section>
  )
}

function Ledger({ rows }: { rows: NotificationRow[] }) {
  const groups = groupNotifications(rows)
  return (
    <div className="mt-6 overflow-hidden rounded-lg bg-card ring-1 ring-rule">
      <dl className="grid grid-cols-2 gap-px bg-rule">
        <Figure label="On" value={groups.on.length} tone="text-primary" />
        <Figure label="Off" value={groups.off.length} tone={groups.off.length ? "text-shuttle" : "text-foreground"} />
      </dl>
      <p className="border-t border-rule px-5 py-3 text-sm text-muted-foreground md:px-6">
        <span className="label mr-2 text-foreground">iPhone</span>
        Notifications only work once the app is on the home screen: in Safari, tap Share, then Add to Home Screen, and open it from there.
      </p>
      <Group
        title="Off"
        hint={groups.on.length === 0 ? "Nobody has turned them on yet." : "Won't see alerts. Worth a word."}
        rows={groups.off}
        emphasis
      />
      <Group title="On" hint="Get the club's alerts." rows={groups.on} />
    </div>
  )
}

function Group({ title, hint, rows, emphasis = false }: { title: string; hint: string; rows: NotificationRow[]; emphasis?: boolean }) {
  if (rows.length === 0) return null
  return (
    <section aria-label={`Notifications ${title.toLowerCase()}`} className="border-t border-rule px-5 py-4 md:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="label flex items-center gap-2 text-foreground">
          {emphasis && <span aria-hidden className="h-3 w-1 rounded-full bg-shuttle" />}
          {title} <span className="figures text-muted-foreground">· {rows.length}</span>
        </h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {rows.map((r) => {
          const note = devicesNote(r.devices)
          return (
            <li
              key={r.clerkUserId}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm ring-1",
                emphasis ? "bg-shuttle/10 font-semibold text-foreground ring-shuttle/40" : "bg-background text-foreground ring-rule",
                r.displayName === null && "italic text-muted-foreground",
              )}
            >
              {r.displayName ?? "Unnamed member"}
              {note && <span className="figures ml-2 text-xs font-normal not-italic text-muted-foreground">· {note}</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Figure({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="flex flex-col gap-1 bg-card px-5 py-4 md:px-6">
      <dt className="label text-muted-foreground">{label}</dt>
      <dd className={cn("display figures text-4xl", tone)}>{value}</dd>
    </div>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="mt-6 rounded-lg bg-card p-5 text-muted-foreground ring-1 ring-rule md:p-8">{children}</p>
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in as a club admin to use this page."
    if (error.status === 403) return "This page is for the club's admins."
    if (error.status === 400 || error.status === 404) return "The member list isn't open at this address yet."
  }
  return "Couldn't reach the club right now."
}
