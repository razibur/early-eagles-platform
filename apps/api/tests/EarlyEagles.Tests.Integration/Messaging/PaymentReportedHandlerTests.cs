using System.Text.Json;
using Azure.Messaging.ServiceBus;
using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Application.Abstractions.Payments;
using EarlyEagles.Application.Payments;
using EarlyEagles.Domain.Payments;
using EarlyEagles.Infrastructure.Messaging;
using EarlyEagles.Infrastructure.Outbox;
using EarlyEagles.Tests.Integration.Persistence;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Tests.Integration.Messaging;

// P1-026.4 — a PaymentReported published the way the outbox publishes it
// reaches the emulator's payment-reports subscription (infra/local/servicebus/
// Config.json), and the hosted handler turns it into a push. Same collection as
// the other bus tests, so no two of them read one subscription at once.
[Collection(PostgresCollectionDefinition.Name)]
public class PaymentReportedHandlerTests
{
    private static readonly TimeSpan ReceiveWait = TimeSpan.FromSeconds(5);

    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    [ServiceBusEmulatorFact]
    public async Task Published_PaymentReported_Is_Pushed_To_The_Admins()
    {
        await using var client = new ServiceBusClient(ServiceBusEmulatorFactAttribute.ConnectionString);
        var sender = new SignallingPushSender();
        var services = new ServiceCollection();
        services.AddSingleton<IPaymentPushDirectory>(new OneDeviceDirectory());
        services.AddSingleton<IPushSender>(sender);
        services.AddSingleton<IPushSubscriptionPruner>(new NoPruner());
        services.AddScoped<PaymentReportedNotifier>();
        await using var provider = services.BuildServiceProvider();
        using var handler = new PaymentReportedHandler(
            client,
            Options.Create(new ServiceBusOptions()),
            provider.GetRequiredService<IServiceScopeFactory>(),
            new SignallingLogger<PaymentReportedHandler>());

        await handler.StartAsync(CancellationToken.None);
        try
        {
            var reported = new PaymentReported(PostgresFixture.AlphaTenantId, Guid.NewGuid(), Guid.NewGuid(), "user_1", 1850);
            await PublishAsync(client, reported);

            var pushed = await sender.Pushed.Task.WaitAsync(TimeSpan.FromSeconds(30));
            Assert.Equal("Karim reported $18.50", pushed.Title);
            Assert.Equal($"payment-{reported.PaymentId:N}", pushed.Tag);
        }
        finally
        {
            await handler.StopAsync(CancellationToken.None);
        }
    }

    [ServiceBusEmulatorFact]
    public async Task Each_Payment_Subscription_Gets_Only_Its_Own_Event()
    {
        await using var client = new ServiceBusClient(ServiceBusEmulatorFactAttribute.ConnectionString);
        await using var reports = client.CreateReceiver("domain-events", PaymentReportedHandler.SubscriptionName);
        await using var confirmations = client.CreateReceiver("domain-events", PaymentConfirmedHandler.SubscriptionName);
        await PurgeAsync(reports);
        await PurgeAsync(confirmations);

        var reported = await PublishAsync(client, new PaymentReported(PostgresFixture.AlphaTenantId, Guid.NewGuid(), Guid.NewGuid(), "user_1", 1500));
        var confirmed = await PublishAsync(client, new PaymentConfirmed(PostgresFixture.AlphaTenantId, Guid.NewGuid(), Guid.NewGuid(), "user_1", 1500));

        Assert.Equal([reported], await MessageIdsAsync(reports));
        Assert.Equal([confirmed], await MessageIdsAsync(confirmations));
    }

    private static async Task<string> PublishAsync<TEvent>(ServiceBusClient client, TEvent domainEvent)
    {
        // As OutboxDomainEventDispatcher writes the row: full type name, web JSON.
        var row = OutboxMessage.Create(
            Guid.NewGuid(),
            PostgresFixture.AlphaTenantId,
            typeof(TEvent).FullName!,
            JsonSerializer.Serialize(domainEvent, WebJson),
            DateTimeOffset.UtcNow);
        await using var sender = client.CreateSender("domain-events");
        await new ServiceBusOutboxPublisher(sender).PublishAsync(row, CancellationToken.None);
        return row.Id.ToString();
    }

    private static async Task PurgeAsync(ServiceBusReceiver receiver)
    {
        while ((await receiver.ReceiveMessagesAsync(50, TimeSpan.FromSeconds(1))).Count > 0)
        {
        }
    }

    private static async Task<List<string>> MessageIdsAsync(ServiceBusReceiver receiver)
    {
        var ids = new List<string>();
        IReadOnlyList<ServiceBusReceivedMessage> batch;
        while ((batch = await receiver.ReceiveMessagesAsync(10, ReceiveWait)).Count > 0)
        {
            foreach (var message in batch)
            {
                ids.Add(message.MessageId);
                await receiver.CompleteMessageAsync(message);
            }
        }

        return ids;
    }

    private sealed class OneDeviceDirectory : IPaymentPushDirectory
    {
        public Task<PaymentPushFacts?> FindAsync(Guid tenantId, Guid paymentId, CancellationToken cancellationToken) =>
            Task.FromResult<PaymentPushFacts?>(new PaymentPushFacts(
                "Karim",
                new DateOnly(2026, 11, 8),
                "K Rahman",
                [new PushDevice(Guid.NewGuid(), "https://fcm.googleapis.com/fcm/send/a", "p", "a")]));
    }

    private sealed class SignallingPushSender : IPushSender
    {
        public TaskCompletionSource<PushMessage> Pushed { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Task<PushDelivery> SendAsync(PushDevice device, PushMessage message, CancellationToken cancellationToken)
        {
            Pushed.TrySetResult(message);
            return Task.FromResult(PushDelivery.Delivered);
        }
    }

    private sealed class NoPruner : IPushSubscriptionPruner
    {
        public Task RemoveAsync(Guid tenantId, IReadOnlyCollection<Guid> subscriptionIds, CancellationToken cancellationToken) => Task.CompletedTask;
    }
}
