using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Application.Abstractions.Payments;
using EarlyEagles.Application.Payments;
using EarlyEagles.Domain.Payments;

namespace EarlyEagles.Tests.Unit.Payments;

// P1-026.1 — what the admins' devices are sent when a member reports a payment,
// and what happens when a device is gone or a push fails.
public class PaymentReportedNotifierTests
{
    private static readonly Guid TenantId = Guid.NewGuid();
    private static readonly Guid PaymentId = Guid.Parse("0193a6f0-1111-7000-8000-00000000abcd");
    private static readonly PaymentReported Reported = new(TenantId, Guid.NewGuid(), PaymentId, "user_1", 1850);

    private static readonly PushDevice Phone = new(Guid.NewGuid(), "https://fcm.googleapis.com/fcm/send/phone", "p256dh-1", "auth-1");
    private static readonly PushDevice Laptop = new(Guid.NewGuid(), "https://updates.push.services.mozilla.com/wpush/v2/laptop", "p256dh-2", "auth-2");
    private static readonly PushDevice Tablet = new(Guid.NewGuid(), "https://web.push.apple.com/tablet", "p256dh-3", "auth-3");

    [Fact]
    public async Task Every_Admin_Device_Gets_The_Same_Message()
    {
        var sender = new ScriptedSender();
        var pruner = new RecordingPruner();

        await new PaymentReportedNotifier(new FixedDirectory(Facts(Phone, Laptop)), sender, pruner).NotifyAsync(Reported, CancellationToken.None);

        Assert.Equal([Phone, Laptop], sender.Sent.Select(s => s.Device));
        var message = Assert.Single(sender.Sent.Select(s => s.Message).Distinct());
        Assert.Equal(new PushMessage("Karim reported $18.50", "Zelle from K Rahman, for Sunday, Nov 8. Tap to confirm.", "/admin", "payment-0193a6f011117000800000000000abcd"), message);
        Assert.Empty(pruner.Removed);
    }

    [Fact]
    public void A_Member_With_No_Name_Reads_As_A_Member_And_Typed_Text_Is_Trimmed()
    {
        var message = PaymentReportedNotifier.MessageFor(Reported, new PaymentPushFacts("  ", new DateOnly(2026, 11, 8), "  K Rahman ", []));

        Assert.Equal("A member reported $18.50", message.Title);
        Assert.Equal("Zelle from K Rahman, for Sunday, Nov 8. Tap to confirm.", message.Body);
    }

    [Fact]
    public async Task Devices_The_Push_Service_Calls_Gone_Are_Pruned_In_That_Club()
    {
        var sender = new ScriptedSender { [Laptop] = PushDelivery.Gone, [Tablet] = PushDelivery.Gone };
        var pruner = new RecordingPruner();

        await new PaymentReportedNotifier(new FixedDirectory(Facts(Phone, Laptop, Tablet)), sender, pruner).NotifyAsync(Reported, CancellationToken.None);

        var (tenant, ids) = Assert.Single(pruner.Removed);
        Assert.Equal(TenantId, tenant);
        Assert.Equal([Laptop.SubscriptionId, Tablet.SubscriptionId], ids);
    }

    [Fact]
    public async Task A_Failing_Device_Does_Not_Stop_The_Others_And_The_Failure_Propagates_So_The_Bus_Retries()
    {
        var sender = new ScriptedSender { Failing = Phone, [Tablet] = PushDelivery.Gone };
        var pruner = new RecordingPruner();
        var notifier = new PaymentReportedNotifier(new FixedDirectory(Facts(Phone, Laptop, Tablet)), sender, pruner);

        var thrown = await Assert.ThrowsAsync<HttpRequestException>(() => notifier.NotifyAsync(Reported, CancellationToken.None));

        Assert.Equal("Push service down.", thrown.Message);
        Assert.Equal([Phone, Laptop, Tablet], sender.Sent.Select(s => s.Device));
        Assert.Equal([Tablet.SubscriptionId], Assert.Single(pruner.Removed).Ids);
    }

    [Fact]
    public async Task No_Admin_Device_Sends_Nothing()
    {
        var sender = new ScriptedSender();

        await new PaymentReportedNotifier(new FixedDirectory(Facts()), sender, new RecordingPruner()).NotifyAsync(Reported, CancellationToken.None);

        Assert.Empty(sender.Sent);
    }

    [Fact]
    public async Task An_Unknown_Payment_Sends_Nothing()
    {
        var sender = new ScriptedSender();

        await new PaymentReportedNotifier(new FixedDirectory(null), sender, new RecordingPruner()).NotifyAsync(Reported, CancellationToken.None);

        Assert.Empty(sender.Sent);
    }

    [Fact]
    public async Task Cancellation_Stops_At_Once()
    {
        using var cancelled = new CancellationTokenSource();
        await cancelled.CancelAsync();
        var sender = new ScriptedSender { Cancels = true };
        var notifier = new PaymentReportedNotifier(new FixedDirectory(Facts(Phone, Laptop)), sender, new RecordingPruner());

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => notifier.NotifyAsync(Reported, cancelled.Token));

        Assert.Single(sender.Sent);
    }

    private static PaymentPushFacts Facts(params PushDevice[] devices) =>
        new("Karim", new DateOnly(2026, 11, 8), "K Rahman", devices);

    private sealed class FixedDirectory(PaymentPushFacts? facts) : IPaymentPushDirectory
    {
        public Task<PaymentPushFacts?> FindAsync(Guid tenantId, Guid paymentId, CancellationToken cancellationToken) => Task.FromResult(facts);
    }

    private sealed class ScriptedSender : Dictionary<PushDevice, PushDelivery>, IPushSender
    {
        public List<(PushDevice Device, PushMessage Message)> Sent { get; } = [];

        public PushDevice? Failing { get; init; }

        public bool Cancels { get; init; }

        public Task<PushDelivery> SendAsync(PushDevice device, PushMessage message, CancellationToken cancellationToken)
        {
            Sent.Add((device, message));
            if (Cancels)
            {
                cancellationToken.ThrowIfCancellationRequested();
            }

            if (device == Failing)
            {
                throw new HttpRequestException("Push service down.");
            }

            return Task.FromResult(TryGetValue(device, out var delivery) ? delivery : PushDelivery.Delivered);
        }
    }

    private sealed class RecordingPruner : IPushSubscriptionPruner
    {
        public List<(Guid TenantId, IReadOnlyCollection<Guid> Ids)> Removed { get; } = [];

        public Task RemoveAsync(Guid tenantId, IReadOnlyCollection<Guid> subscriptionIds, CancellationToken cancellationToken)
        {
            Removed.Add((tenantId, subscriptionIds.ToList()));
            return Task.CompletedTask;
        }
    }
}
