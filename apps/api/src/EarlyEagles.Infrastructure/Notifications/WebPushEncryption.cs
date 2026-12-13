using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>
/// Message encryption for Web Push (P1-026.3): RFC 8291 over RFC 8188's
/// <c>aes128gcm</c> content coding, written on the BCL's ECDH, HKDF and
/// AES-GCM rather than a package. One record, so the body is
/// <c>salt(16) | rs(4) | idlen(1) | sender key(65) | ciphertext | tag(16)</c>.
/// </summary>
public static class WebPushEncryption
{
    /// <summary>The record size written in the header. One record always fits.</summary>
    public const int RecordSize = 4096;

    /// <summary>
    /// The largest payload that still makes a body push services accept
    /// (4096 bytes): 4096 − header 86 − delimiter 1 − tag 16.
    /// </summary>
    public const int MaxPayloadBytes = 3993;

    private const int HeaderLength = 16 + 4 + 1 + 65;

    /// <summary>Encrypts with a fresh sender key and salt.</summary>
    public static byte[] Encrypt(ReadOnlySpan<byte> payload, ReadOnlySpan<byte> browserPublicKey, ReadOnlySpan<byte> authSecret)
    {
        using var senderKey = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        return Encrypt(payload, browserPublicKey, authSecret, senderKey, RandomNumberGenerator.GetBytes(16));
    }

    /// <summary>Encrypts with a given sender key and salt: for tests against RFC 8291's example.</summary>
    public static byte[] Encrypt(
        ReadOnlySpan<byte> payload,
        ReadOnlySpan<byte> browserPublicKey,
        ReadOnlySpan<byte> authSecret,
        ECDiffieHellman senderKey,
        ReadOnlySpan<byte> salt)
    {
        ArgumentNullException.ThrowIfNull(senderKey);
        if (payload.Length > MaxPayloadBytes)
        {
            throw new ArgumentException($"A push payload is at most {MaxPayloadBytes} bytes; this one is {payload.Length}.", nameof(payload));
        }

        if (browserPublicKey.Length != 65 || browserPublicKey[0] != 0x04)
        {
            throw new ArgumentException("The browser key (p256dh) must be an uncompressed P-256 point, 65 bytes.", nameof(browserPublicKey));
        }

        if (authSecret.Length != 16)
        {
            throw new ArgumentException("The auth secret must be 16 bytes.", nameof(authSecret));
        }

        if (salt.Length != 16)
        {
            throw new ArgumentException("The salt must be 16 bytes.", nameof(salt));
        }

        var senderPublic = PublicPoint(senderKey.ExportParameters(false));
        using var browserKey = ECDiffieHellman.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint { X = browserPublicKey[1..33].ToArray(), Y = browserPublicKey[33..65].ToArray() },
        });
        var sharedSecret = senderKey.DeriveRawSecretAgreement(browserKey.PublicKey);

        // RFC 8291 §3.4: IKM = HKDF(salt = auth, ikm = ECDH secret, info = "WebPush: info" 0 ua_public as_public).
        var keyInfo = Concat(Encoding.ASCII.GetBytes("WebPush: info\0"), browserPublicKey, senderPublic);
        var ikm = HKDF.DeriveKey(HashAlgorithmName.SHA256, sharedSecret, 32, authSecret.ToArray(), keyInfo);

        // RFC 8188 §2.2–2.3: the content key and nonce from the record salt.
        var cek = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 16, salt.ToArray(), Encoding.ASCII.GetBytes("Content-Encoding: aes128gcm\0"));
        var nonce = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 12, salt.ToArray(), Encoding.ASCII.GetBytes("Content-Encoding: nonce\0"));

        // One record, so it is also the last: payload then the 0x02 delimiter, no padding.
        var plaintext = new byte[payload.Length + 1];
        payload.CopyTo(plaintext);
        plaintext[^1] = 0x02;

        var body = new byte[HeaderLength + plaintext.Length + 16];
        salt.CopyTo(body);
        BinaryPrimitives.WriteUInt32BigEndian(body.AsSpan(16, 4), RecordSize);
        body[20] = 65;
        senderPublic.CopyTo(body.AsSpan(21));

        using var aes = new AesGcm(cek, 16);
        aes.Encrypt(nonce, plaintext, body.AsSpan(HeaderLength, plaintext.Length), body.AsSpan(HeaderLength + plaintext.Length, 16));
        return body;
    }

    /// <summary>The uncompressed point <c>04 | X | Y</c>.</summary>
    public static byte[] PublicPoint(ECParameters parameters)
    {
        var point = new byte[65];
        point[0] = 0x04;
        (parameters.Q.X ?? throw new ArgumentException("The key has no public point.", nameof(parameters))).CopyTo(point, 1);
        (parameters.Q.Y ?? throw new ArgumentException("The key has no public point.", nameof(parameters))).CopyTo(point, 33);
        return point;
    }

    private static byte[] Concat(ReadOnlySpan<byte> a, ReadOnlySpan<byte> b, ReadOnlySpan<byte> c)
    {
        var result = new byte[a.Length + b.Length + c.Length];
        a.CopyTo(result);
        b.CopyTo(result.AsSpan(a.Length));
        c.CopyTo(result.AsSpan(a.Length + b.Length));
        return result;
    }
}
