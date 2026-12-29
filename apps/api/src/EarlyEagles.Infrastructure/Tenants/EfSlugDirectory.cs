using EarlyEagles.Application.Abstractions.Tenancy;
using EarlyEagles.Infrastructure.Persistence;
using EarlyEagles.Infrastructure.Tenancy;
using Microsoft.EntityFrameworkCore;

namespace EarlyEagles.Infrastructure.Tenants;

/// <summary>
/// EF Core <see cref="ISlugDirectory"/> (P2-010.4). Platform work with no club
/// resolved, so it bypasses the query filter and reads slugs only, on the
/// unique slug index. Opens its own context, as <see cref="EfClerkTenantDirectory"/> does.
/// </summary>
public sealed class EfSlugDirectory : ISlugDirectory
{
    private readonly DbContextOptions<ApplicationDbContext> options;

    public EfSlugDirectory(DbContextOptions<ApplicationDbContext> options)
    {
        this.options = options;
    }

    public async Task<IReadOnlySet<string>> TakenAsync(IReadOnlyCollection<string> slugs, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(slugs);
        if (slugs.Count == 0)
        {
            return new HashSet<string>(StringComparer.Ordinal);
        }

        await using var context = new ApplicationDbContext(options, new TenantContext());
        var taken = await context.Tenants
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(t => slugs.Contains(t.Slug))
            .Select(t => t.Slug)
            .ToListAsync(cancellationToken)
            .ConfigureAwait(false);
        return taken.ToHashSet(StringComparer.Ordinal);
    }
}
