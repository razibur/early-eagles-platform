namespace EarlyEagles.Application.Members;

/// <summary>
/// One member and how many of their browsers can receive this club's
/// notifications (P1-036.1). <c>Devices</c> is 0 when they have none: on an
/// iPhone that usually means the app was never added to the home screen,
/// which iOS requires before a page may ask.
/// </summary>
public sealed record MemberNotificationStatus(string ClerkUserId, string? DisplayName, string? ImageUrl, int Devices);
