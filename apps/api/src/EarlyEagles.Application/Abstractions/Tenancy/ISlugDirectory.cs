namespace EarlyEagles.Application.Abstractions.Tenancy;

/// <summary>
/// Which slugs clubs already hold (P2-010.4). Platform work across every club,
/// active or not: a slug stays taken while its row exists.
/// </summary>
public interface ISlugDirectory
{
    /// <summary>The members of <paramref name="slugs"/> that some club holds.</summary>
    Task<IReadOnlySet<string>> TakenAsync(IReadOnlyCollection<string> slugs, CancellationToken cancellationToken);
}
