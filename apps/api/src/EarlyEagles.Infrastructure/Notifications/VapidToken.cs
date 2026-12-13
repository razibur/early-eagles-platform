using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>
/// The VAPID header (RFC 8292, P1-026.3): an ES256 JWT for the push service's
/// origin, signed with the club's private key, sent as
/// <c>Authorization: vapid t=&lt;jwt&gt;, k=&lt;public key&gt;</c>.
/// </summary>
public static class VapidToken
{
    /// <summary>How long a token is good for. RFC 8292 allows up to 24 hours.</summary>
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(12);

    public static string Create(Uri endpoint, string subject, ECDsa signingKey, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(endpoint);
        ArgumentNullException.ThrowIfNull(signingKey);

        var header = Base64Url.Encode("{\"typ\":\"JWT\",\"alg\":\"ES256\"}"u8);
        var claims = Base64Url.Encode(JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object>
        {
            ["aud"] = endpoint.GetLeftPart(UriPartial.Authority),
            ["exp"] = (now + Lifetime).ToUnixTimeSeconds(),
            ["sub"] = subject,
        }));
        var signingInput = $"{header}.{claims}";

        // ES256 wants r | s (IEEE P1363), which is what SignData gives by default.
        var signature = signingKey.SignData(Encoding.ASCII.GetBytes(signingInput), HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        return $"{signingInput}.{Base64Url.Encode(signature)}";
    }

    public static string AuthorizationValue(string token, string publicKey) => $"t={token}, k={publicKey}";
}
