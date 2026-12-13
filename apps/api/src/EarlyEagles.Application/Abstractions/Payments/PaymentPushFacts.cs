using EarlyEagles.Application.Abstractions.Notifications;

namespace EarlyEagles.Application.Abstractions.Payments;

/// <summary>
/// What the "payment reported" push says and where it goes (P1-026).
/// <c>MemberName</c> is <c>null</c> when Clerk has no name for them;
/// <c>AdminDevices</c> is every subscribed browser of the club's admins.
/// </summary>
public sealed record PaymentPushFacts(
    string? MemberName,
    DateOnly SessionDate,
    string SenderName,
    IReadOnlyList<PushDevice> AdminDevices);
