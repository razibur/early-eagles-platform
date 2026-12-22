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
/// The first consumer on the bus (P0-052): reads the <c>payments</c>
/// subscription of the <c>domain-events</c> topic, which the P0-051 filter
/// limits to <c>Subject = PaymentConfirmed</c>, logs each event and emails the
/// club's admins (P1-010).
/// </summary>
/// <remarks>
/// A message carrying no payment id has nothing to email about and is completed
/// after the log line. A body that isn't JSON throws, so it dead-letters rather
/// than vanishing. A redelivery is harmless: the email's idempotency key is
/// built from the <c>MessageId</c>.
/// </remarks>
public sealed class PaymentConfirmedHandler : SubscriptionHandler
{
    public const string SubscriptionName = "payments";

    private static readonly JsonSerializerOptions PayloadOptions = new(JsonSerializerDefaults.Web);

    private readonly IServiceScopeFactory scopeFactory;

    public PaymentConfirmedHandler(
        ServiceBusClient client,
        IOptions<ServiceBusOptions> options,
        IServiceScopeFactory scopeFactory,
        ILogger<PaymentConfirmedHandler> logger)
        : base(client, options, logger)
    {
        this.scopeFactory = scopeFactory;
    }

    public override string Subscription => SubscriptionName;

    public override async Task HandleAsync(ServiceBusReceivedMessage message, CancellationToken cancellationToken)
    {
        LogReceived(message);

        var confirmed = message.Body.ToObjectFromJson<PaymentConfirmed>(PayloadOptions);
        if (confirmed is null || confirmed.PaymentId == Guid.Empty)
        {
            return;
        }

        using var scope = scopeFactory.CreateScope();
        await scope.ServiceProvider
            .GetRequiredService<PaymentConfirmedNotifier>()
            .NotifyAsync(confirmed, message.MessageId, cancellationToken)
            .ConfigureAwait(false);
    }
}
