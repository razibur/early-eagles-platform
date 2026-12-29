namespace EarlyEagles.Application.Tenants;

/// <summary>The answer to <see cref="CheckSlugQuery"/>: the status, and a free slug to offer when it isn't free (none when nothing fits).</summary>
public sealed record SlugCheck(SlugStatus Status, string? Suggestion);
