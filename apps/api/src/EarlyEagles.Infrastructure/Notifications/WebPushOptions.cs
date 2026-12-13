using System.Security.Cryptography;

namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>
/// The <c>WebPush</c> configuration section (P1-026.3): the club's VAPID key
/// pair (P0-068.1) and a contact for push services. The private key is a
/// secret: Key Vault in Azure, user-secrets on a laptop
/// (<c>WebPush__PrivateKey</c>), never appsettings. Unset means no push leaves
/// the process: <see cref="LoggingPushSender"/> is registered instead.
/// </summary>
/// <remarks>
/// The public key must be the same one the web app is built with
/// (<c>NEXT_PUBLIC_VAPID_PUBLIC_KEY</c>), or push services refuse every push.
/// </remarks>
public sealed class WebPushOptions
{
    public const string SectionName = "WebPush";

    /// <summary>The uncompressed P-256 public key, base64url (87 characters, 65 bytes).</summary>
    public string? PublicKey { get; set; }

    /// <summary>The private scalar, base64url (43 characters, 32 bytes).</summary>
    public string? PrivateKey { get; set; }

    /// <summary>
    /// How a push service reaches the club's operator if pushes misbehave:
    /// <c>mailto:…</c> or an <c>https:</c> URL (RFC 8292 <c>sub</c>).
    /// </summary>
    public string? Subject { get; set; }

    public bool IsConfigured => !string.IsNullOrEmpty(PrivateKey);

    public static bool IsValidSubject(string? subject) =>
        Uri.TryCreate(subject, UriKind.Absolute, out var uri)
        && ((uri.Scheme == Uri.UriSchemeMailto && uri.UserInfo.Length > 0) || uri.Scheme == Uri.UriSchemeHttps);

    /// <summary>
    /// The signing key from the two halves; <c>null</c> when either is malformed
    /// or the public key isn't the private key's.
    /// </summary>
    public ECDsa? TryCreateSigningKey()
    {
        var publicKey = Base64Url.TryDecode(PublicKey);
        var privateKey = Base64Url.TryDecode(PrivateKey);
        if (publicKey is not { Length: 65 } || publicKey[0] != 0x04 || privateKey is not { Length: 32 })
        {
            return null;
        }

        ECDsa? key = null;
        try
        {
            key = ECDsa.Create(new ECParameters
            {
                Curve = ECCurve.NamedCurves.nistP256,
                D = privateKey,
                Q = new ECPoint { X = publicKey[1..33], Y = publicKey[33..65] },
            });

            // Import checks the point is on the curve; a sign/verify round trip
            // checks the two halves belong together.
            byte[] probe = [1, 2, 3];
            using var check = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = key.ExportParameters(false).Q });
            if (!check.VerifyData(probe, key.SignData(probe, HashAlgorithmName.SHA256), HashAlgorithmName.SHA256)
                || !WebPushEncryption.PublicPoint(key.ExportParameters(false)).AsSpan().SequenceEqual(publicKey))
            {
                key.Dispose();
                return null;
            }

            return key;
        }
        catch (Exception exception) when (exception is CryptographicException or PlatformNotSupportedException)
        {
            key?.Dispose();
            return null;
        }
    }
}
