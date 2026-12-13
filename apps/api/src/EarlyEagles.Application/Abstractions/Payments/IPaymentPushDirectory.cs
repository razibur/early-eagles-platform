namespace EarlyEagles.Application.Abstractions.Payments;

/// <summary>
/// Looks up a reported payment for the push consumer (P1-026). Like
/// <see cref="IPaymentEmailDirectory"/>, it runs outside any request: the
/// tenant is an explicit argument and every read is scoped to it.
/// </summary>
public interface IPaymentPushDirectory
{
    /// <summary>The push's facts; <c>null</c> when the tenant has no such payment.</summary>
    Task<PaymentPushFacts?> FindAsync(Guid tenantId, Guid paymentId, CancellationToken cancellationToken);
}
