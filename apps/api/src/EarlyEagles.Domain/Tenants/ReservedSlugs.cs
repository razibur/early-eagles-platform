using System.Collections.Frozen;

namespace EarlyEagles.Domain.Tenants;

/// <summary>
/// Subdomains no club can take (P2-010.1). These are the platform's own
/// addresses (<c>www</c>, <c>api</c>, <c>status</c>), words a visitor would
/// mistake for the platform speaking (<c>admin</c>, <c>billing</c>,
/// <c>support</c>), and the brand. A club on <c>login.earlyeagles.club</c>
/// could pass itself off as the platform's sign-in page.
/// </summary>
/// <remarks>
/// Checked when a slug is chosen (<see cref="Tenant.Create"/>, and so the Clerk
/// webhook through <see cref="Tenant.IsValidSlug"/>), not when a club is loaded.
/// Before adding a name, check that no live club has it already.
/// </remarks>
public static class ReservedSlugs
{
    /// <summary>The reserved names, lowercase, sorted.</summary>
    public static readonly IReadOnlyList<string> All =
    [
        "about", "account", "accounts", "admin", "administrator", "api", "app", "apps", "assets", "auth",
        "billing", "blog", "cdn", "chat", "checkout", "clerk", "community", "console", "contact", "dashboard",
        "dev", "docs", "earlyeagles", "email", "files", "ftp", "health", "help", "images", "imap",
        "internal", "legal", "login", "logout", "mail", "media", "metrics", "news", "null", "onboarding",
        "operator", "platform", "pop", "preview", "pricing", "privacy", "prod", "production", "ready", "register",
        "root", "sandbox", "security", "sign-in", "sign-up", "signin", "signup", "smtp", "staff", "staging",
        "static", "status", "storage", "stripe", "support", "system", "terms", "undefined", "webhook", "webhooks",
        "www", "www1", "www2", "wwww",
    ];

    private static readonly FrozenSet<string> Set = All.ToFrozenSet(StringComparer.Ordinal);

    /// <summary>True when <paramref name="slug"/> is reserved. Slugs are lowercase, so the match is exact.</summary>
    public static bool Contains(string? slug) => slug is not null && Set.Contains(slug);
}
