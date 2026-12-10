import { cn } from "@/lib/utils"

// Loading placeholders (P1-025.1). `Skeleton` is what assistive tech hears: a
// status region whose text says what is loading ("Loading your dues"). A
// status region is named by its author, never by its content, so a bare
// aria-label on a span (what the cards used before) was silently ignored. The
// grey shapes inside are SkeletonBlocks, hidden from assistive tech; they
// pulse unless the device asks for reduced motion. Spans throughout, so a
// skeleton is valid wherever its card's text would be (a <dd>, a <p>'s parent).

export function Skeleton({ label, className, children }: { label: string; className?: string; children?: React.ReactNode }) {
  return (
    <span role="status" className={cn("block", className)}>
      <span className="sr-only">{label}</span>
      <span aria-hidden className="block">
        {children}
      </span>
    </span>
  )
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <span data-skeleton-block className={cn("block animate-pulse rounded bg-muted motion-reduce:animate-none", className)} />
}
