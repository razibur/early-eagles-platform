using Microsoft.Extensions.Logging;

namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>Source-generated logging for the push senders. Endpoints identify a browser: only subscription ids are logged.</summary>
internal static partial class WebPushSenderLog
{
    [LoggerMessage(EventId = 1800, Level = LogLevel.Information, Message = "Push subscription {SubscriptionId} is gone ({Status}); it will be pruned")]
    public static partial void Gone(ILogger logger, Guid subscriptionId, int status);

    [LoggerMessage(EventId = 1801, Level = LogLevel.Warning, Message = "Push subscription {SubscriptionId} was not sent to: not a known push service, or keys that don't decode; it will be pruned")]
    public static partial void Refused(ILogger logger, Guid subscriptionId);

    [LoggerMessage(EventId = 1802, Level = LogLevel.Information, Message = "Push \"{Title}\" for subscription {SubscriptionId} was not sent: WebPush:PrivateKey is not set")]
    public static partial void NotSent(ILogger logger, string title, Guid subscriptionId);
}
