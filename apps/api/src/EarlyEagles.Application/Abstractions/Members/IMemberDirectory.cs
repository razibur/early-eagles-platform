using EarlyEagles.Application.Members;

namespace EarlyEagles.Application.Abstractions.Members;

/// <summary>
/// Read side for the club's member directory. Implementations read through the
/// tenant query filter, so every entry belongs to the ambient tenant.
/// </summary>
public interface IMemberDirectory
{
    /// <summary>Every current member by name, case-insensitive; unnamed members last, then by Clerk id so the order is stable.</summary>
    Task<IReadOnlyList<MemberDirectoryEntry>> ListAsync(CancellationToken cancellationToken);
}
