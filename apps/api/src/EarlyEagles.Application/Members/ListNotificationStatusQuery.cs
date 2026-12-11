using Mediator;

namespace EarlyEagles.Application.Members;

/// <summary>
/// Every current member of the ambient club with their number of subscribed
/// devices, ordered like the directory (P1-036.1). Admins only: it says who
/// can be reached, which members don't see about each other.
/// </summary>
public sealed record ListNotificationStatusQuery : IQuery<IReadOnlyList<MemberNotificationStatus>>;
