using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Application.Abstractions.Payments;
using EarlyEagles.Domain.Tenants;
using EarlyEagles.Infrastructure.Persistence;
using EarlyEagles.Infrastructure.Tenancy;
using Microsoft.EntityFrameworkCore;

namespace EarlyEagles.Infrastructure.Payments;

/// <summary>
/// EF Core <see cref="IPaymentPushDirectory"/> (P1-026.2). Like
/// <see cref="EfPaymentEmailDirectory"/>, it runs from a bus consumer with no
/// ambient tenant: it opens its own context, bypasses the query filter and
/// names the tenant in every read itself.
/// </summary>
/// <remarks>
/// Devices are joined to the club's <em>current</em> admins, not read from the
/// subscriptions alone: an admin stepped down to member, or removed from the
/// club, stops getting payment pushes even though their browser is still
/// subscribed.
/// </remarks>
public sealed class EfPaymentPushDirectory : IPaymentPushDirectory
{
    private readonly DbContextOptions<ApplicationDbContext> options;

    public EfPaymentPushDirectory(DbContextOptions<ApplicationDbContext> options)
    {
        this.options = options;
    }

    public async Task<PaymentPushFacts?> FindAsync(Guid tenantId, Guid paymentId, CancellationToken cancellationToken)
    {
        await using var context = new ApplicationDbContext(options, new TenantContext());

        var payment = await context.SessionPayments
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.Id == paymentId)
            .Select(p => new { p.SessionId, p.ClerkUserId, p.SenderName })
            .SingleOrDefaultAsync(cancellationToken)
            .ConfigureAwait(false);
        if (payment is null)
        {
            return null;
        }

        var sessionDate = await context.Sessions
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(s => s.TenantId == tenantId && s.Id == payment.SessionId)
            .Select(s => s.Date)
            .SingleAsync(cancellationToken)
            .ConfigureAwait(false);

        var memberName = await context.TenantMembers
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(m => m.TenantId == tenantId && m.ClerkUserId == payment.ClerkUserId)
            .Select(m => m.DisplayName)
            .SingleOrDefaultAsync(cancellationToken)
            .ConfigureAwait(false);

        var admins = context.TenantMembers
            .IgnoreQueryFilters()
            .Where(m => m.TenantId == tenantId && m.Role == TenantMemberRole.TenantAdmin)
            .Select(m => m.ClerkUserId);

        var devices = await context.PushSubscriptions
            .IgnoreQueryFilters()
            .AsNoTracking()
            .Where(s => s.TenantId == tenantId && admins.Contains(s.ClerkUserId))
            .OrderBy(s => s.CreatedAt)
            .ThenBy(s => s.Id)
            .Select(s => new PushDevice(s.Id, s.Endpoint, s.P256dh, s.Auth))
            .ToListAsync(cancellationToken)
            .ConfigureAwait(false);

        return new PaymentPushFacts(memberName, sessionDate, payment.SenderName, devices);
    }
}
