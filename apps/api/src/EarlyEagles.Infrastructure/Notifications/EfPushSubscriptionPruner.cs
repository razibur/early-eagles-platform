using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Infrastructure.Persistence;
using EarlyEagles.Infrastructure.Tenancy;
using Microsoft.EntityFrameworkCore;

namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>
/// EF Core <see cref="IPushSubscriptionPruner"/> (P1-026.2): deletes
/// subscriptions a push service reported gone. Runs from a bus consumer with no
/// ambient tenant, so it opens its own context and names the tenant in the
/// delete: an id from another club is never touched.
/// </summary>
/// <remarks>
/// Not audited: nobody chose this, the push service told us the browser is
/// gone, and the member subscribing again recreates the row. It is a single set
/// delete (<c>ExecuteDeleteAsync</c>), so the change tracker and its
/// interceptors are not involved.
/// </remarks>
public sealed class EfPushSubscriptionPruner : IPushSubscriptionPruner
{
    private readonly DbContextOptions<ApplicationDbContext> options;

    public EfPushSubscriptionPruner(DbContextOptions<ApplicationDbContext> options)
    {
        this.options = options;
    }

    public async Task RemoveAsync(Guid tenantId, IReadOnlyCollection<Guid> subscriptionIds, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(subscriptionIds);
        if (subscriptionIds.Count == 0)
        {
            return;
        }

        await using var context = new ApplicationDbContext(options, new TenantContext());
        var ids = subscriptionIds.ToArray();
        await context.PushSubscriptions
            .IgnoreQueryFilters()
            .Where(s => s.TenantId == tenantId && ids.Contains(s.Id))
            .ExecuteDeleteAsync(cancellationToken)
            .ConfigureAwait(false);
    }
}
