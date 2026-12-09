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
