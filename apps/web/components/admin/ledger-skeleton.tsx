import { Skeleton, SkeletonBlock } from "@/components/ui/skeleton"

// The placeholder for the admin's two ledgers, the roll call and the dues desk
// (P1-025.2). It is drawn in the ledger's own frame (the four-figure tally, the
// session line, then a couple of groups), at the ledger's own spacing, so the
// answer drops into place instead of pushing the page about. `rows` mimics the
// dues desk's one-per-line rows; `chips`, the roll call's wrapped name chips.
// `figures` is the tally's width: 4 for the ledgers, 2 for the notifications
// panel (P1-036.2).

export function LedgerSkeleton({ label, groups, figures = 4 }: { label: string; groups: "chips" | "rows"; figures?: 2 | 4 }) {
  return (
    <Skeleton label={label} className="mt-6 overflow-hidden rounded-lg bg-card ring-1 ring-rule">
      <span className={figures === 4 ? "grid grid-cols-2 gap-px bg-rule sm:grid-cols-4" : "grid grid-cols-2 gap-px bg-rule"}>
        {Array.from({ length: figures }, (_, i) => (
          <span key={i} className="flex flex-col gap-1 bg-card px-5 py-4 md:px-6">
            <SkeletonBlock className="my-1 h-3 w-16" />
            <SkeletonBlock className="h-10 w-12" />
          </span>
        ))}
      </span>
      <span className="block border-t border-rule px-5 py-3 md:px-6">
        <SkeletonBlock className="h-5 w-72 max-w-full" />
      </span>
      {[0, 1].map((group) => (
        <span key={group} className="block border-t border-rule px-5 py-4 md:px-6">
          <SkeletonBlock className="h-4 w-28" />
          {groups === "chips" ? (
            <span className="mt-3 flex flex-wrap gap-2">
              {["w-24", "w-20", "w-28"].map((w) => (
                <SkeletonBlock key={w} className={`h-8 rounded-md ${w}`} />
              ))}
            </span>
          ) : (
            <span className="mt-3 block space-y-3">
              <SkeletonBlock className="h-11 w-full rounded-md" />
              <SkeletonBlock className="h-11 w-full rounded-md" />
            </span>
          )}
        </span>
      ))}
    </Skeleton>
  )
}
