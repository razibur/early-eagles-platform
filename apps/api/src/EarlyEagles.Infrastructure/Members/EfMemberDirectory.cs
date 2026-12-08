using EarlyEagles.Application.Abstractions.Members;
using EarlyEagles.Application.Members;
using EarlyEagles.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EarlyEagles.Infrastructure.Members;

/// <summary>
/// EF <see cref="IMemberDirectory"/>. Reads through the request's context, so the
/// tenant query filter limits it to the ambient club.
/// </summary>
public sealed class EfMemberDirectory : IMemberDirectory
{
    private readonly ApplicationDbContext context;

    public EfMemberDirectory(ApplicationDbContext context)
    {
        this.context = context;
    }

    public async Task<IReadOnlyList<MemberDirectoryEntry>> ListAsync(CancellationToken cancellationToken)
    {
        var members = await context.TenantMembers
            .AsNoTracking()
            .Select(m => new MemberDirectoryEntry(m.ClerkUserId, m.DisplayName, m.ImageUrl, m.Role))
            .ToListAsync(cancellationToken)
            .ConfigureAwait(false);

        // A club is tens of members, so sorting here keeps "case-insensitive" the
        // same on every database collation.
        return members
            .OrderBy(m => m.DisplayName is null)
            .ThenBy(m => m.DisplayName, StringComparer.OrdinalIgnoreCase)
            .ThenBy(m => m.ClerkUserId, StringComparer.Ordinal)
            .ToList();
    }
}
