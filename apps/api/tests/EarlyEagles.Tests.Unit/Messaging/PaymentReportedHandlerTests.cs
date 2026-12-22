using System.Text.Json;
using Azure.Messaging.ServiceBus;
using EarlyEagles.Application;
using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Application.Abstractions.Payments;
using EarlyEagles.Application.Payments;
using EarlyEagles.Domain.Payments;
using EarlyEagles.Infrastructure;
using EarlyEagles.Infrastructure.Messaging;
using EarlyEagles.Infrastructure.Outbox;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Tests.Unit.Messaging;

// P1-026.4 — the payment-reports subscription's handler: a PaymentReported
// body becomes one push per admin device, through the real notifier.
public class PaymentReportedHandlerTests
{
    private const string EmulatorConnectionString =
        "Endpoint=sb://localhost;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;";

    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    [Fact]
    public void Reads_The_Payment_Reports_Subscription()
    {
        Assert.Equal("payment-reports", PaymentReportedHandler.SubscriptionName);
    }

    [Fact]
    public async Task HandleAsync_Pushes_To_Every_Admin_Device_For_A_Reported_Payment()
    {
        var sender = new RecordingPushSender();
        var directory = new TwoDeviceDirectory();
        await using var services = Services(directory, sender);
        await using var client = new ServiceBusClient(EmulatorConnectionString);
        var handler = Handler(client, services, new RecordingLogger());
        var reported = new PaymentReported(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "user_1", 1850);

        await handler.HandleAsync(Message(JsonSerializer.Serialize(reported, WebJson)), CancellationToken.None);

        Assert.Equal((reported.TenantId, reported.PaymentId), directory.AskedFor);
        Assert.Equal(2, sender.Sent.Count);
        Assert.All(sender.Sent, push => Assert.Equal("Karim reported $18.50", push.Message.Title));
        Assert.All(sender.Sent, push => Assert.Equal($"payment-{reported.PaymentId:N}", push.Message.Tag));
    }

    [Fact]
    public async Task HandleAsync_Logs_The_Event_Type_Message_Id_Tenant_And_Delivery()
    {
        var logger = new RecordingLogger();
        await using var services = Services(new TwoDeviceDirectory(), new RecordingPushSender());
        await using var client = new ServiceBusClient(EmulatorConnectionString);
        var handler = Handler(client, services, logger);
        var message = ServiceBusModelFactory.ServiceBusReceivedMessage(
            body: BinaryData.FromString("{}"),
            messageId: "0f8fad5b-d9cb-469f-a165-70867728950e",
            subject: "PaymentReported",
            deliveryCount: 3,
            properties: new Dictionary<string, object>
            {
                ["EventType"] = "EarlyEagles.Domain.Payments.PaymentReported",
                ["TenantId"] = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
            });

        await handler.HandleAsync(message, CancellationToken.None);

        var entry = Assert.Single(logger.Entries);
        Assert.Equal(1301, entry.EventId);
        Assert.Contains("EarlyEagles.Domain.Payments.PaymentReported", entry.Message, StringComparison.Ordinal);
        Assert.Contains("0f8fad5b-d9cb-469f-a165-70867728950e", entry.Message, StringComparison.Ordinal);
        Assert.Contains("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", entry.Message, StringComparison.Ordinal);
        Assert.Contains("delivery 3", entry.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"tenantId":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","amountCents":1500}""")]
    [InlineData("""{"paymentId":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","amountCents":1500}""")]
    public async Task HandleAsync_Pushes_Nothing_Without_A_Payment_And_A_Club(string body)
    {
        var sender = new RecordingPushSender();
        var directory = new TwoDeviceDirectory();
        await using var services = Services(directory, sender);
        await using var client = new ServiceBusClient(EmulatorConnectionString);
        var handler = Handler(client, services, new RecordingLogger());

        await handler.HandleAsync(Message(body), CancellationToken.None);

        Assert.Null(directory.AskedFor);
        Assert.Empty(sender.Sent);
    }

    [Fact]
    public async Task HandleAsync_Throws_On_A_Body_That_Is_Not_Json_So_It_Dead_Letters()
    {
        await using var services = Services(new TwoDeviceDirectory(), new RecordingPushSender());
        await using var client = new ServiceBusClient(EmulatorConnectionString);
        var handler = Handler(client, services, new RecordingLogger());

        await Assert.ThrowsAsync<JsonException>(() => handler.HandleAsync(Message("not json"), CancellationToken.None));
    }

    [Fact]
    public async Task HandleAsync_Throws_When_A_Push_Fails_So_The_Bus_Retries()
    {
        var sender = new RecordingPushSender { FailFirst = true };
        await using var services = Services(new TwoDeviceDirectory(), sender);
        await using var client = new ServiceBusClient(EmulatorConnectionString);
        var handler = Handler(client, services, new RecordingLogger());
        var reported = new PaymentReported(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "user_1", 1500);

        await Assert.ThrowsAsync<HttpRequestException>(
            () => handler.HandleAsync(Message(JsonSerializer.Serialize(reported, WebJson)), CancellationToken.None));
        Assert.Equal(2, sender.Attempts);
    }

    [Fact]
    public void Registered_Only_When_A_Bus_Is_Configured()
    {
        Assert.DoesNotContain(HostedServiceTypes([]), t => t == typeof(PaymentReportedHandler));
        Assert.Contains(HostedServiceTypes(new() { ["ConnectionStrings:ServiceBus"] = EmulatorConnectionString }), t => t == typeof(PaymentReportedHandler));
    }

    [Fact]
    public void The_Notifier_Resolves_From_The_Real_Registrations()
    {
        var services = new ServiceCollection();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:Postgres"] = "Host=localhost;Database=x" })
            .Build();
        services.AddLogging();
        services.AddApplication();
        services.AddInfrastructure(configuration);
        using var provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        using var scope = provider.CreateScope();

        Assert.NotNull(scope.ServiceProvider.GetRequiredService<PaymentReportedNotifier>());
    }

    private static ServiceProvider Services(IPaymentPushDirectory directory, IPushSender sender)
    {
        var services = new ServiceCollection();
        services.AddSingleton(directory);
        services.AddSingleton(sender);
        services.AddSingleton<IPushSubscriptionPruner>(new NoPruner());
        services.AddScoped<PaymentReportedNotifier>();
        return services.BuildServiceProvider();
    }

    private static PaymentReportedHandler Handler(ServiceBusClient client, ServiceProvider services, ILogger<PaymentReportedHandler> logger) =>
        new(client, Options.Create(new ServiceBusOptions()), services.GetRequiredService<IServiceScopeFactory>(), logger);

    private static ServiceBusReceivedMessage Message(string body) =>
        ServiceBusModelFactory.ServiceBusReceivedMessage(body: BinaryData.FromString(body), messageId: "m1", subject: "PaymentReported");

    private static List<Type?> HostedServiceTypes(Dictionary<string, string?> settings)
    {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(settings).Build());
        return services
            .Where(d => d.ServiceType == typeof(IHostedService))
            .Select(d => d.ImplementationType)
            .ToList();
    }

    private sealed record LogEntry(int EventId, string Message);

    private sealed record SentPush(PushDevice Device, PushMessage Message);

    private sealed class TwoDeviceDirectory : IPaymentPushDirectory
    {
        public (Guid TenantId, Guid PaymentId)? AskedFor { get; private set; }

        public Task<PaymentPushFacts?> FindAsync(Guid tenantId, Guid paymentId, CancellationToken cancellationToken)
        {
            AskedFor = (tenantId, paymentId);
            return Task.FromResult<PaymentPushFacts?>(new PaymentPushFacts(
                "Karim",
                new DateOnly(2026, 11, 8),
                "K Rahman",
                [
                    new PushDevice(Guid.NewGuid(), "https://fcm.googleapis.com/fcm/send/a", "p", "a"),
                    new PushDevice(Guid.NewGuid(), "https://fcm.googleapis.com/fcm/send/b", "p", "a"),
                ]));
        }
    }

    private sealed class RecordingPushSender : IPushSender
    {
        public bool FailFirst { get; init; }

        public int Attempts { get; private set; }

        public List<SentPush> Sent { get; } = [];

        public Task<PushDelivery> SendAsync(PushDevice device, PushMessage message, CancellationToken cancellationToken)
        {
            Attempts++;
            if (FailFirst && Attempts == 1)
            {
                throw new HttpRequestException("push service unavailable");
            }

            Sent.Add(new SentPush(device, message));
            return Task.FromResult(PushDelivery.Delivered);
        }
    }

    private sealed class NoPruner : IPushSubscriptionPruner
    {
        public Task RemoveAsync(Guid tenantId, IReadOnlyCollection<Guid> subscriptionIds, CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private sealed class RecordingLogger : ILogger<PaymentReportedHandler>
    {
        public List<LogEntry> Entries { get; } = [];

        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            ArgumentNullException.ThrowIfNull(formatter);
            Entries.Add(new LogEntry(eventId.Id, formatter(state, exception)));
        }
    }
}
