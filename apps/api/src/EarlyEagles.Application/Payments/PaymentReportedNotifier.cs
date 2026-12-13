using System.Globalization;
using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Application.Abstractions.Payments;
using EarlyEagles.Domain.Payments;

namespace EarlyEagles.Application.Payments;

/// <summary>
/// Pushes "a member reported a payment" to every device of the club's admins
/// (P1-026), so they can confirm it from <c>/admin</c>. English only (ADR-0003).
/// </summary>
/// <remarks>
/// <para>
/// Every device is tried even when one fails. Devices the push service calls
/// gone are pruned. Then the first failure is rethrown, so the bus retries the
/// message.
/// </para>
/// <para>
/// A retry pushes again to devices that already got it. The tag is the
/// payment's id, so the second notification replaces the first rather than
/// stacking. A payment reported again after a rejection reuses the tag too.
/// </para>
/// </remarks>
public sealed class PaymentReportedNotifier
{
    private readonly IPaymentPushDirectory directory;
    private readonly IPushSender sender;
    private readonly IPushSubscriptionPruner pruner;

    public PaymentReportedNotifier(IPaymentPushDirectory directory, IPushSender sender, IPushSubscriptionPruner pruner)
    {
        this.directory = directory;
        this.sender = sender;
        this.pruner = pruner;
    }

    public static PushMessage MessageFor(PaymentReported reported, PaymentPushFacts facts)
    {
        ArgumentNullException.ThrowIfNull(reported);
        ArgumentNullException.ThrowIfNull(facts);

        var member = string.IsNullOrWhiteSpace(facts.MemberName) ? "A member" : facts.MemberName.Trim();
        var amount = string.Create(CultureInfo.InvariantCulture, $"${reported.AmountCents / 100m:0.00}");
        var date = facts.SessionDate.ToString("dddd, MMM d", CultureInfo.InvariantCulture);
        return new PushMessage(
            $"{member} reported {amount}",
            $"Zelle from {facts.SenderName.Trim()}, for {date}. Tap to confirm.",
            "/admin",
            $"payment-{reported.PaymentId:N}");
    }

    public async Task NotifyAsync(PaymentReported reported, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(reported);

        var facts = await directory.FindAsync(reported.TenantId, reported.PaymentId, cancellationToken).ConfigureAwait(false);
        if (facts is null || facts.AdminDevices.Count == 0)
        {
            return;
        }

        var message = MessageFor(reported, facts);
        var gone = new List<Guid>();
        Exception? failure = null;
        foreach (var device in facts.AdminDevices)
        {
            try
            {
                if (await sender.SendAsync(device, message, cancellationToken).ConfigureAwait(false) == PushDelivery.Gone)
                {
                    gone.Add(device.SubscriptionId);
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                failure ??= exception;
            }
        }

        if (gone.Count > 0)
        {
            await pruner.RemoveAsync(reported.TenantId, gone, cancellationToken).ConfigureAwait(false);
        }

        if (failure is not null)
        {
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Throw(failure);
        }
    }
}
