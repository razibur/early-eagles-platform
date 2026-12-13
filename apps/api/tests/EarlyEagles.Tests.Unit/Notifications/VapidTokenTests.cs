using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EarlyEagles.Infrastructure.Notifications;

namespace EarlyEagles.Tests.Unit.Notifications;

// P1-026.3 — the VAPID JWT (RFC 8292): ES256 over the push service's origin.
public class VapidTokenTests
{
    [Fact]
    public void Signs_An_Es256_Jwt_For_The_Endpoints_Origin()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var now = new DateTimeOffset(2026, 12, 13, 10, 0, 0, TimeSpan.Zero);

        var token = VapidToken.Create(new Uri("https://updates.push.services.mozilla.com/wpush/v2/abc?x=1"), "mailto:admin@earlyeagles.club", key, now);

        var header = JsonDocument.Parse(Base64Url.TryDecode(token.Split('.')[0])!).RootElement;
        Assert.Equal("ES256", header.GetProperty("alg").GetString());
        Assert.Equal("JWT", header.GetProperty("typ").GetString());
        var claims = Verify(token, key);
        Assert.Equal("https://updates.push.services.mozilla.com", claims.GetProperty("aud").GetString());
        Assert.Equal(now.AddHours(12).ToUnixTimeSeconds(), claims.GetProperty("exp").GetInt64());
    }

    [Fact]
    public void Another_Key_Does_Not_Verify_It()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        using var other = ECDsa.Create(ECCurve.NamedCurves.nistP256);

        var token = VapidToken.Create(new Uri("https://fcm.googleapis.com/fcm/send/x"), "mailto:a@b.example", key, DateTimeOffset.UtcNow);

        Assert.ThrowsAny<Exception>(() => Verify(token, other));
    }

    // Checks the signature with the public half only, as a push service does, and returns the claims.
    internal static JsonElement Verify(string token, ECDsa key)
    {
        var parts = token.Split('.');
        Assert.Equal(3, parts.Length);
        var signature = Base64Url.TryDecode(parts[2])!;
        Assert.Equal(64, signature.Length);
        using var verifier = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = key.ExportParameters(false).Q });
        Assert.True(verifier.VerifyData(Encoding.ASCII.GetBytes($"{parts[0]}.{parts[1]}"), signature, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation));
        return JsonDocument.Parse(Base64Url.TryDecode(parts[1])!).RootElement;
    }
}
