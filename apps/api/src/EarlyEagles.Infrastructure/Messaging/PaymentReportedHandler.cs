using System.Text.Json;
using Azure.Messaging.ServiceBus;
using EarlyEagles.Application.Payments;
using EarlyEagles.Domain.Payments;
using EarlyEagles.Infrastructure.Outbox;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Infrastructure.Messaging;

/// <summary>
/// Reads the <c>payment-reports</c> subscription of the <c>domain-events</c>
/// topic, which the P0-051 filter limits to <c>Subject = PaymentReported</c>,
/// and pushes the report to the club's admins' devices (P1-026).
/// </summary>
/// <remarks>
/// <para>
/// A message without a payment or club id has nothing to push about and is
/// completed after the log line. A body that isn't JSON throws, so it
/// dead-letters rather than vanishing.
/// </para>
/// <para>
/// When a device's push fails, <see cref="PaymentReportedNotifier"/> rethrows
/// after trying the rest, so the message is redelivered. Devices that already
/// got it see the same notification replaced (same tag), not a second one.
/// </para>
/// </remarks>
public sealed class PaymentReportedHandler : SubscriptionHandler
{
    public const string SubscriptionName = "payment-reports";

    private static readonly JsonSerializerOptions PayloadOptions = new(JsonSerializerDefaults.Web);

    private readonly IServiceScopeFactory scopeFactory;

    public PaymentReportedHandler(
        ServiceBusClient client,
        IOptions<ServiceBusOptions> options,
        IServiceScopeFactory scopeFactory,
        ILogger<PaymentReportedHandler> logger)
        : base(client, options, logger)
    {
        this.scopeFactory = scopeFactory;
    }

    public override string Subscription => SubscriptionName;

    public override async Task HandleAsync(ServiceBusReceivedMessage message, CancellationToken cancellationToken)
    {
        LogReceived(message);

        var reported = message.Body.ToObjectFromJson<PaymentReported>(PayloadOptions);
        if (reported is null || reported.PaymentId == Guid.Empty || reported.TenantId == Guid.Empty)
        {
            return;
        }

        using var scope = scopeFactory.CreateScope();
        await scope.ServiceProvider
            .GetRequiredService<PaymentReportedNotifier>()
            .NotifyAsync(reported, cancellationToken)
            .ConfigureAwait(false);
    }
}
