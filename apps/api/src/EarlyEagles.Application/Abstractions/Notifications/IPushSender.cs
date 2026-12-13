namespace EarlyEagles.Application.Abstractions.Notifications;

/// <summary>
/// Sends one Web Push message to one browser (P1-026): encrypted for the
/// browser's keys and signed with the club's VAPID key. Throws when the push
/// service fails for any reason other than the subscription being gone, so the
/// caller's bus message is retried.
/// </summary>
public interface IPushSender
{
    Task<PushDelivery> SendAsync(PushDevice device, PushMessage message, CancellationToken cancellationToken);
}
