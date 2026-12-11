using EarlyEagles.Application.Abstractions.Members;
using Mediator;

namespace EarlyEagles.Application.Members;

public sealed class ListNotificationStatusQueryHandler : IQueryHandler<ListNotificationStatusQuery, IReadOnlyList<MemberNotificationStatus>>
{
    private readonly IMemberDirectory directory;

    public ListNotificationStatusQueryHandler(IMemberDirectory directory)
    {
        this.directory = directory;
    }

    public async ValueTask<IReadOnlyList<MemberNotificationStatus>> Handle(ListNotificationStatusQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);
        return await directory.ListNotificationStatusAsync(cancellationToken).ConfigureAwait(false);
    }
}
