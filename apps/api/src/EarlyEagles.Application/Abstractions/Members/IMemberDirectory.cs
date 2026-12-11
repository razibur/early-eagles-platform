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

    /// <summary>
    /// Every current member, in <see cref="ListAsync"/>'s order, with how many of
    /// their browsers hold a push subscription in this club. A subscription
    /// whose owner has left the club is not counted for anyone.
    /// </summary>
    Task<IReadOnlyList<MemberNotificationStatus>> ListNotificationStatusAsync(CancellationToken cancellationToken);
}
