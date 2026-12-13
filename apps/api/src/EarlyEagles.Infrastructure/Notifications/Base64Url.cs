namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>Unpadded base64url (RFC 4648 §5), as browsers and VAPID write keys.</summary>
public static class Base64Url
{
    public static string Encode(ReadOnlySpan<byte> bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    /// <summary>Decodes, padded or not; <c>null</c> when it isn't base64url.</summary>
    public static byte[]? TryDecode(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var trimmed = text.Trim().TrimEnd('=');
        if (!trimmed.All(c => char.IsAsciiLetterOrDigit(c) || c == '-' || c == '_') || trimmed.Length % 4 == 1)
        {
            return null;
        }

        var base64 = trimmed.Replace('-', '+').Replace('_', '/');
        base64 += new string('=', (4 - (base64.Length % 4)) % 4);
        try
        {
            return Convert.FromBase64String(base64);
        }
        catch (FormatException)
        {
            return null;
        }
    }
}
