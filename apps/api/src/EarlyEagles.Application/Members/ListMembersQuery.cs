using Mediator;

namespace EarlyEagles.Application.Members;

/// <summary>Every current member of the ambient club, by name, unnamed members last (P1-018.1).</summary>
public sealed record ListMembersQuery : IQuery<IReadOnlyList<MemberDirectoryEntry>>;
