"use client"

import Link from "next/link"

import { useConsentStore } from "@/lib/stores/consent-store"

// Site footer (P0-076.1): the permanent way back into the cookie choice, and
// the policy link. Kept small; it's legal plumbing, not navigation. Small type,
// though, not small targets: each is 44 px tall, the height iOS asks for, so a
// thumb on a 320 px phone doesn't miss (P1-024.1).
export function SiteFooter() {
  const openPreferences = useConsentStore((state) => state.openPreferences)

  return (
    <footer className="mt-auto border-t border-rule">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 px-5 py-3 text-[0.6875rem] font-bold uppercase tracking-[0.18em] text-muted-foreground md:px-8 lg:px-12">
        <span className="inline-flex min-h-11 items-center">© {new Date().getFullYear()} Skylights LLC</span>
        <Link href="/cookies" className="inline-flex min-h-11 items-center transition-colors hover:text-foreground">
          Cookie policy
        </Link>
        <button type="button" onClick={openPreferences} className="inline-flex min-h-11 items-center uppercase tracking-[0.18em] transition-colors hover:text-foreground">
          Cookie settings
        </button>
      </div>
    </footer>
  )
}
