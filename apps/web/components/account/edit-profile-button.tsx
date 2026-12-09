"use client"

import { useClerk } from "@clerk/nextjs"
import { PenLine } from "lucide-react"

// Opens Clerk's own profile window (P1-021). Rendered only under
// ClerkProvider, i.e. when authMode() is "clerk". The name and photo are
// Clerk's; a change there reaches the club through the user.updated webhook
// (P0-036.5.2).
export function EditProfileButton() {
  const { openUserProfile } = useClerk()
  return (
    <button
      type="button"
      onClick={() => openUserProfile()}
      className="label inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-foreground ring-1 ring-rule transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <PenLine aria-hidden className="size-4" />
      Edit name and photo
    </button>
  )
}
