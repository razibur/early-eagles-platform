namespace EarlyEagles.Application.Abstractions.Notifications;

/// <summary>How one push went (P1-026). Any other failure is thrown.</summary>
public enum PushDelivery
{
    /// <summary>The push service accepted it.</summary>
    Delivered,

    /// <summary>
    /// The push service no longer knows the subscription (404 / 410): the
    /// member unsubscribed, cleared site data or uninstalled. Prune it.
    /// </summary>
    Gone,
}
