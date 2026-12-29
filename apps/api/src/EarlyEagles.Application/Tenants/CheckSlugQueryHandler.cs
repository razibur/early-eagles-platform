using EarlyEagles.Application.Abstractions.Tenancy;
using EarlyEagles.Domain.Tenants;
using Mediator;

namespace EarlyEagles.Application.Tenants;

public sealed class CheckSlugQueryHandler : IQueryHandler<CheckSlugQuery, SlugCheck>
{
    /// <summary>Longest input looked at; a club's name is far shorter.</summary>
    public const int MaxInputLength = 200;

    /// <summary>How many numbered slugs are tried (<c>-2</c> to <c>-10</c>) before giving up on a suggestion.</summary>
    public const int HighestNumber = 10;

    private readonly ISlugDirectory directory;

    public CheckSlugQueryHandler(ISlugDirectory directory)
    {
        this.directory = directory;
    }

    public async ValueTask<SlugCheck> Handle(CheckSlugQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);
        var input = query.Input.Length > MaxInputLength ? query.Input[..MaxInputLength] : query.Input;

        if (Tenant.IsValidSlug(input))
        {
            var taken = await directory.TakenAsync([input], cancellationToken).ConfigureAwait(false);
            if (!taken.Contains(input))
            {
                return new SlugCheck(SlugStatus.Free, null);
            }

            return new SlugCheck(SlugStatus.Taken, await FirstFreeAsync(input, includeBase: false, cancellationToken).ConfigureAwait(false));
        }

        var status = ReservedSlugs.Contains(input) ? SlugStatus.Reserved : SlugStatus.Invalid;
        var basis = SlugSuggestion.From(input);
        var suggestion = basis is null ? null : await FirstFreeAsync(basis, includeBase: true, cancellationToken).ConfigureAwait(false);
        return new SlugCheck(status, suggestion);
    }

    // basis itself (when asked), then basis-2 … basis-10: the first no club holds.
    private async Task<string?> FirstFreeAsync(string basis, bool includeBase, CancellationToken cancellationToken)
    {
        var candidates = new List<string>(HighestNumber);
        if (includeBase)
        {
            candidates.Add(basis);
        }

        for (var number = 2; number <= HighestNumber; number++)
        {
            candidates.Add(SlugSuggestion.Numbered(basis, number));
        }

        var taken = await directory.TakenAsync(candidates, cancellationToken).ConfigureAwait(false);
        return candidates.Find(candidate => !taken.Contains(candidate));
    }
}
