// The club's member directory, as GET /members returns it (P1-018.1). The
// roster only needs to know who the admins are (P1-018.2).

/** The Clerk ids of the club's admins, or an empty set if the answer isn't a member list. */
export function adminIds(value: unknown): Set<string> {
  if (!Array.isArray(value)) return new Set()
  return new Set(
    value
      .filter((m) => typeof m === "object" && m !== null && typeof m.clerkUserId === "string" && m.role === "TenantAdmin")
      .map((m) => m.clerkUserId as string),
  )
}

/** One person's entry as the club holds it (P1-021). */
export type MemberProfile = { displayName: string | null; imageUrl: string | null; isAdmin: boolean }

/** The entry for this Clerk user in a GET /members answer, or null if they aren't in it or it isn't a member list. */
export function profileOf(value: unknown, clerkUserId: string): MemberProfile | null {
  if (!Array.isArray(value)) return null
  const entry = value.find((m) => typeof m === "object" && m !== null && m.clerkUserId === clerkUserId)
  if (!entry) return null
  return {
    displayName: typeof entry.displayName === "string" ? entry.displayName : null,
    imageUrl: typeof entry.imageUrl === "string" ? entry.imageUrl : null,
    isAdmin: entry.role === "TenantAdmin",
  }
}
