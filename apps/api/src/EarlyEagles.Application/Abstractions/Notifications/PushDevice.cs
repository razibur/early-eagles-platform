namespace EarlyEagles.Application.Abstractions.Notifications;

/// <summary>
/// One subscribed browser to push to (P1-026): the stored
/// <c>PushSubscription</c>'s id (to prune it when the push service says it is
/// gone), its endpoint and the browser's two keys.
/// </summary>
public sealed record PushDevice(Guid SubscriptionId, string Endpoint, string P256dh, string Auth);
