using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using EarlyEagles.Infrastructure.Notifications;

namespace EarlyEagles.Tests.Unit.Notifications;

// P1-026.3 — RFC 8291 encryption: the RFC's own worked example byte for byte,
// then a round trip decrypted the way a browser does.
public class WebPushEncryptionTests
{
    [Fact]
    public void Matches_The_Worked_Example_In_Rfc_8291_Appendix_A()
    {
        // Public test values from RFC 8291 Appendix A; they protect nothing.
        var senderPublic = Base64Url.TryDecode("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8")!;
        using var senderKey = ECDiffieHellman.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            D = Base64Url.TryDecode("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
            Q = new ECPoint { X = senderPublic[1..33], Y = senderPublic[33..65] },
        });

        var body = WebPushEncryption.Encrypt(
            "When I grow up, I want to be a watermelon"u8,
            Base64Url.TryDecode("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4")!,
            Base64Url.TryDecode("BTBZMqHH6r4Tts7J_aSIgg")!,
            senderKey,
            Base64Url.TryDecode("DGv6ra1nlYgDCS1FRnbzlw")!);

        Assert.Equal(
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
            Base64Url.Encode(body));
    }

    [Fact]
    public void A_Browser_Decrypts_It_Back_To_The_Payload()
    {
        using var browser = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var auth = RandomNumberGenerator.GetBytes(16);
        var payload = Encoding.UTF8.GetBytes("""{"title":"Karim reported $18.50"}""");

        var body = WebPushEncryption.Encrypt(payload, WebPushEncryption.PublicPoint(browser.ExportParameters(false)), auth);

        Assert.Equal(payload, Decrypt(body, browser, auth));
        Assert.Equal(WebPushEncryption.RecordSize, (int)BinaryPrimitives.ReadUInt32BigEndian(body.AsSpan(16, 4)));
    }

    [Fact]
    public void Each_Push_Uses_A_Fresh_Key_And_Salt()
    {
        using var browser = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var point = WebPushEncryption.PublicPoint(browser.ExportParameters(false));
        var auth = RandomNumberGenerator.GetBytes(16);

        var first = WebPushEncryption.Encrypt("same"u8, point, auth);
        var second = WebPushEncryption.Encrypt("same"u8, point, auth);

        Assert.NotEqual(first[..16], second[..16]);
        Assert.NotEqual(first[21..86], second[21..86]);
    }

    [Fact]
    public void The_Largest_Payload_Fits_The_4096_Byte_Body_And_One_More_Byte_Is_Refused()
    {
        using var browser = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var point = WebPushEncryption.PublicPoint(browser.ExportParameters(false));
        var auth = RandomNumberGenerator.GetBytes(16);

        Assert.Equal(4096, WebPushEncryption.Encrypt(new byte[WebPushEncryption.MaxPayloadBytes], point, auth).Length);
        Assert.Throws<ArgumentException>(() => WebPushEncryption.Encrypt(new byte[WebPushEncryption.MaxPayloadBytes + 1], point, auth));
    }

    // The receiving side of RFC 8291, written from the RFC rather than from the sender.
    internal static byte[] Decrypt(byte[] body, ECDiffieHellman browser, byte[] auth)
    {
        var salt = body[..16];
        Assert.Equal(65, body[20]);
        var senderPublic = body[21..86];
        using var sender = ECDiffieHellman.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint { X = senderPublic[1..33], Y = senderPublic[33..65] },
        });
        var browserPublic = WebPushEncryption.PublicPoint(browser.ExportParameters(false));

        var ecdh = browser.DeriveRawSecretAgreement(sender.PublicKey);
        var prkKey = HMACSHA256.HashData(auth, ecdh);
        var ikm = HMACSHA256.HashData(prkKey, (byte[])[.. "WebPush: info\0"u8, .. browserPublic, .. senderPublic, 1]);
        var prk = HMACSHA256.HashData(salt, ikm);
        var cek = HMACSHA256.HashData(prk, (byte[])[.. "Content-Encoding: aes128gcm\0"u8, 1])[..16];
        var nonce = HMACSHA256.HashData(prk, (byte[])[.. "Content-Encoding: nonce\0"u8, 1])[..12];

        var cipher = body[86..^16];
        var plain = new byte[cipher.Length];
        using var aes = new AesGcm(cek, 16);
        aes.Decrypt(nonce, cipher, body[^16..], plain);
        Assert.Equal(0x02, plain[^1]);
        return plain[..^1];
    }
}
