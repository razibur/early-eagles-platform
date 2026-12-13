using EarlyEagles.Application.Abstractions.Notifications;
using Microsoft.Extensions.Logging;

namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>
/// <see cref="IPushSender"/> used when no VAPID key is configured (before
/// P0-068.1, a laptop, a test host): logs that a push would have gone out and
/// sends nothing, so callers run end to end without keys.
/// </summary>
public sealed class LoggingPushSender : IPushSender
{
    private readonly ILogger<LoggingPushSender> logger;

    public LoggingPushSender(ILogger<LoggingPushSender> logger) => this.logger = logger;

    public Task<PushDelivery> SendAsync(PushDevice device, PushMessage message, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(device);
        ArgumentNullException.ThrowIfNull(message);

        WebPushSenderLog.NotSent(logger, message.Title, device.SubscriptionId);
        return Task.FromResult(PushDelivery.Delivered);
    }
}
