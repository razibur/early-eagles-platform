using EarlyEagles.Application.Abstractions.Members;
using Mediator;

namespace EarlyEagles.Application.Members;

public sealed class ListMembersQueryHandler : IQueryHandler<ListMembersQuery, IReadOnlyList<MemberDirectoryEntry>>
{
    private readonly IMemberDirectory directory;

    public ListMembersQueryHandler(IMemberDirectory directory)
    {
        this.directory = directory;
    }

    public async ValueTask<IReadOnlyList<MemberDirectoryEntry>> Handle(ListMembersQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);
        return await directory.ListAsync(cancellationToken).ConfigureAwait(false);
    }
}
