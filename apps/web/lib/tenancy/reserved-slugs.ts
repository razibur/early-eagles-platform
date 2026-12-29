// Subdomains no club can take (P2-010.1); a host on one is the platform, not
// a club (P2-010.2). A copy of the API's list in
// apps/api/src/EarlyEagles.Domain/Tenants/ReservedSlugs.cs, which is the
// authority: e2e/tenant-subdomain.spec.ts fails when the two differ. Change
// both together.
export const RESERVED_SLUGS: readonly string[] = [
  "about", "account", "accounts", "admin", "administrator", "api", "app", "apps", "assets", "auth",
  "billing", "blog", "cdn", "chat", "checkout", "clerk", "community", "console", "contact", "dashboard",
  "dev", "docs", "earlyeagles", "email", "files", "ftp", "health", "help", "images", "imap",
  "internal", "legal", "login", "logout", "mail", "media", "metrics", "news", "null", "onboarding",
  "operator", "platform", "pop", "preview", "pricing", "privacy", "prod", "production", "ready", "register",
  "root", "sandbox", "security", "sign-in", "sign-up", "signin", "signup", "smtp", "staff", "staging",
  "static", "status", "storage", "stripe", "support", "system", "terms", "undefined", "webhook", "webhooks",
  "www", "www1", "www2", "wwww",
]

const reserved = new Set(RESERVED_SLUGS)

/** True for one of the platform's own labels. Labels are compared lowercase. */
export function isReservedSlug(label: string): boolean {
  return reserved.has(label)
}
