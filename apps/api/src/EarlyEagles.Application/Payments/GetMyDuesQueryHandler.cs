using EarlyEagles.Application.Abstractions.Payments;
using EarlyEagles.Application.Abstractions.Tenancy;
using Mediator;

namespace EarlyEagles.Application.Payments;

public sealed class GetMyDuesQueryHandler : IQueryHandler<GetMyDuesQuery, MyDues>
{
    private readonly IPaymentReader reader;
    private readonly IClubClock clubClock;

    public GetMyDuesQueryHandler(IPaymentReader reader, IClubClock clubClock)
    {
        this.reader = reader;
        this.clubClock = clubClock;
    }

    public async ValueTask<MyDues> Handle(GetMyDuesQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var clubNow = await clubClock.GetNowAsync(cancellationToken).ConfigureAwait(false);
        var sessions = await reader.ListDuesAsync(query.ClerkUserId, clubNow, cancellationToken).ConfigureAwait(false);
        return new MyDues(sessions, sessions.Sum(s => s.AmountCents));
    }
}
