namespace EarlyEagles.Api.RateLimiting;

/// <summary>
/// The <c>RateLimits</c> configuration section (P2-010.6): how often one
/// visitor may call the anonymous endpoints. A visitor is their IP address,
/// as the web app forwards it (<c>ForwardedTenantHostMiddleware</c>).
/// </summary>
public sealed class RateLimitOptions
{
    public const string SectionName = "RateLimits";

    /// <summary>
    /// Subdomain checks one visitor may make per window. Sign-up checks as the
    /// owner types (debounced), so a person stays far below this; a script
    /// trying names doesn't.
    /// </summary>
    public int SlugCheckPermitLimit { get; set; } = 30;

    /// <summary>The window, in seconds.</summary>
    public int SlugCheckWindowSeconds { get; set; } = 60;
}
