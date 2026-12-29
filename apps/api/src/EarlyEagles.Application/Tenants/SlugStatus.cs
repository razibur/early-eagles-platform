namespace EarlyEagles.Application.Tenants;

/// <summary>Whether a club can have a subdomain (P2-010.4).</summary>
public enum SlugStatus
{
    /// <summary>A valid slug no club holds.</summary>
    Free,

    /// <summary>Breaks the format rules: length, characters, hyphens.</summary>
    Invalid,

    /// <summary>One of the platform's own names (<c>ReservedSlugs</c>).</summary>
    Reserved,

    /// <summary>A valid slug another club already holds.</summary>
    Taken,
}
