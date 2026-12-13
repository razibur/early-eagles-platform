namespace EarlyEagles.Application.Abstractions.Notifications;

/// <summary>
/// Deletes subscriptions a push service reported gone (P1-026). Runs from a bus
/// consumer with no ambient tenant, so the tenant is explicit and every delete
/// is scoped to it.
/// </summary>
public interface IPushSubscriptionPruner
{
    Task RemoveAsync(Guid tenantId, IReadOnlyCollection<Guid> subscriptionIds, CancellationToken cancellationToken);
}
