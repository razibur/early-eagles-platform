namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>
/// The push services the sender will POST to (P1-026.3). A subscription's
/// endpoint comes from a member's browser, so without a list a member could
/// point the API at any https host, including a name that resolves inside the
/// network. Only the services browsers actually hand out are allowed.
/// </summary>
public static class PushServiceHosts
{
    // Chrome / Edge / Opera / Samsung (FCM), Firefox (Mozilla autopush),
    // Safari (Apple), legacy Edge (WNS).
    private static readonly string[] Exact = ["fcm.googleapis.com", "android.googleapis.com", "web.push.apple.com"];

    private static readonly string[] Suffixes = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

    public static bool IsAllowed(Uri endpoint)
    {
        ArgumentNullException.ThrowIfNull(endpoint);
        if (endpoint.Scheme != Uri.UriSchemeHttps || !endpoint.IsDefaultPort || endpoint.UserInfo.Length > 0)
        {
            return false;
        }

        var host = endpoint.IdnHost.TrimEnd('.').ToLowerInvariant();
        return Exact.Contains(host) || Suffixes.Any(suffix => host.EndsWith(suffix, StringComparison.Ordinal) && host.Length > suffix.Length);
    }
}
