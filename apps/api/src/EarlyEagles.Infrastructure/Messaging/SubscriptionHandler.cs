using Azure.Messaging.ServiceBus;
using EarlyEagles.Infrastructure.Outbox;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Infrastructure.Messaging;

/// <summary>
/// One consumer on one subscription of the <c>domain-events</c> topic (P0-051):
/// the receive loop every handler shares. A subclass names its subscription
/// and handles one message.
/// </summary>
/// <remarks>
/// <para>
/// Messages are completed only after <see cref="HandleAsync"/> returns, so a
/// crash or a throw mid-handle redelivers (up to the subscription's
/// MaxDeliveryCount, then dead-letters). Handlers must therefore tolerate the
/// same <c>MessageId</c> (the outbox row id) arriving twice.
/// </para>
/// <para>
/// One message at a time: a club's events are few, and ordering mistakes are
/// easier to reason about without concurrency.
/// </para>
/// </remarks>
public abstract class SubscriptionHandler : BackgroundService
{
    private readonly ServiceBusClient client;
    private readonly ServiceBusOptions options;

    protected SubscriptionHandler(ServiceBusClient client, IOptions<ServiceBusOptions> options, ILogger logger)
    {
        ArgumentNullException.ThrowIfNull(options);

        this.client = client;
        this.options = options.Value;
        Logger = logger;
    }

    /// <summary>The subscription on the topic this handler reads.</summary>
    public abstract string Subscription { get; }

    protected ILogger Logger { get; }

    /// <summary>Handles one received message. Public so tests can drive it without a bus.</summary>
    public abstract Task HandleAsync(ServiceBusReceivedMessage message, CancellationToken cancellationToken);

    /// <summary>The line every handler writes on receipt: event type, message id, tenant, delivery.</summary>
    protected void LogReceived(ServiceBusReceivedMessage message)
    {
        ArgumentNullException.ThrowIfNull(message);

        message.ApplicationProperties.TryGetValue(ServiceBusOutboxPublisher.TenantIdProperty, out var tenantId);
        message.ApplicationProperties.TryGetValue(ServiceBusOutboxPublisher.EventTypeProperty, out var eventType);

        SubscriptionHandlerLog.Received(
            Logger,
            eventType as string ?? message.Subject,
            message.MessageId,
            tenantId as string ?? "unknown",
            message.DeliveryCount);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await using var processor = client.CreateProcessor(
            options.TopicName,
            Subscription,
            new ServiceBusProcessorOptions { AutoCompleteMessages = false, MaxConcurrentCalls = 1 });

        processor.ProcessMessageAsync += async args =>
        {
            await HandleAsync(args.Message, args.CancellationToken).ConfigureAwait(false);
            await args.CompleteMessageAsync(args.Message, args.CancellationToken).ConfigureAwait(false);
        };
        processor.ProcessErrorAsync += args =>
        {
            SubscriptionHandlerLog.ReceiveFailed(Logger, args.ErrorSource.ToString(), args.EntityPath, args.Exception);
            return Task.CompletedTask;
        };

        await processor.StartProcessingAsync(stoppingToken).ConfigureAwait(false);
        SubscriptionHandlerLog.Started(Logger, options.TopicName, Subscription);

        try
        {
            await Task.Delay(Timeout.Infinite, stoppingToken).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Host shutdown.
        }

        await processor.StopProcessingAsync(CancellationToken.None).ConfigureAwait(false);
    }
}
