namespace EarlyEagles.Application.Payments;

/// <summary>
/// What the member still owes the club (P1-032.3): every Sunday they played
/// that has a fee and no confirmed payment, oldest first, and the sum.
/// </summary>
public sealed record MyDues(IReadOnlyList<DueSession> Sessions, int TotalCents);
