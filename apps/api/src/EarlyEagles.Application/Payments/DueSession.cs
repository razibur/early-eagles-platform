using EarlyEagles.Application.Sessions;

namespace EarlyEagles.Application.Payments;

/// <summary>
/// One Sunday still to settle. <c>AmountCents</c> is what was reported when a
/// payment is waiting for the admin, otherwise the session's fee (what a new
/// or repeated report would be for). <c>Payment</c> is <c>null</c> when nothing
/// was reported; a rejected one carries the admin's reason.
/// </summary>
public sealed record DueSession(Guid SessionId, DateOnly Date, TimeOnly StartTime, string Venue, int AmountCents, MyPayment? Payment);
