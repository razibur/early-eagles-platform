using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Infrastructure.Notifications;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Tests.Unit.Notifications;

// P1-026.3 — what goes over the wire to a push service, and what its answer
// turns into. Keys for both the club and the browser are made here; nothing
// real is involved.
public sealed class WebPushSenderTests : IDisposable
{
    private static readonly PushMessage Message = new("Karim reported $18.50", "Zelle from K Rahman, for Sunday, Nov 8. Tap to confirm.", "/admin", "payment-1");
    private static readonly DateTimeOffset Now = new(2026, 12, 13, 10, 0, 0, TimeSpan.Zero);

    private readonly ECDsa club = ECDsa.Create(ECCurve.NamedCurves.nistP256);
    private readonly ECDiffieHellman browser = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
    private readonly byte[] auth = RandomNumberGenerator.GetBytes(16);

    [Fact]
    public async Task Posts_The_Encrypted_Message_With_Vapid_And_The_Push_Headers()
    {
        HttpRequestMessage? seen = null;
        byte[]? body = null;
        var sender = Sender(async request =>
        {
            seen = request;
            body = await request.Content!.ReadAsByteArrayAsync();
            return new HttpResponseMessage(HttpStatusCode.Created);
        });

        Assert.Equal(PushDelivery.Delivered, await sender.SendAsync(Device(), Message, CancellationToken.None));

        Assert.Equal(HttpMethod.Post, seen!.Method);
        Assert.Equal("https://fcm.googleapis.com/fcm/send/abc123", seen.RequestUri!.ToString());
        Assert.Equal(["aes128gcm"], seen.Content!.Headers.ContentEncoding);
        Assert.Equal("application/octet-stream", seen.Content.Headers.ContentType!.MediaType);
        Assert.Equal(["86400"], seen.Headers.GetValues("TTL"));
        Assert.Equal(["normal"], seen.Headers.GetValues("Urgency"));

        // Authorization: vapid t=<jwt>, k=<club public key>
        Assert.Equal("vapid", seen.Headers.Authorization!.Scheme);
        var parts = seen.Headers.Authorization.Parameter!.Split(", ");
        Assert.Equal($"k={ClubPublic()}", parts[1]);
        var claims = VapidTokenTests.Verify(parts[0]["t=".Length..], club);
        Assert.Equal("https://fcm.googleapis.com", claims.GetProperty("aud").GetString());
        Assert.Equal((Now + VapidToken.Lifetime).ToUnixTimeSeconds(), claims.GetProperty("exp").GetInt64());
        Assert.Equal("mailto:admin@earlyeagles.club", claims.GetProperty("sub").GetString());

        // The body decrypts, the way the browser will, to what sw.js reads.
        var payload = JsonDocument.Parse(WebPushEncryptionTests.Decrypt(body!, browser, auth)).RootElement;
        Assert.Equal(
            """{"title":"Karim reported $18.50","body":"Zelle from K Rahman, for Sunday, Nov 8. Tap to confirm.","url":"/admin","tag":"payment-1"}""",
            payload.GetRawText());
    }

    [Theory]
    [InlineData(HttpStatusCode.OK)]
    [InlineData(HttpStatusCode.Accepted)]
    public async Task Other_Success_Codes_Count_As_Delivered(HttpStatusCode status) =>
        Assert.Equal(PushDelivery.Delivered, await Sender(_ => Task.FromResult(new HttpResponseMessage(status))).SendAsync(Device(), Message, CancellationToken.None));

    [Theory]
    [InlineData(HttpStatusCode.NotFound)]
    [InlineData(HttpStatusCode.Gone)]
    public async Task A_Subscription_The_Service_No_Longer_Knows_Is_Gone(HttpStatusCode status) =>
        Assert.Equal(PushDelivery.Gone, await Sender(_ => Task.FromResult(new HttpResponseMessage(status))).SendAsync(Device(), Message, CancellationToken.None));

    [Theory]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.RequestEntityTooLarge)]
    [InlineData(HttpStatusCode.BadRequest)]
    [InlineData(HttpStatusCode.Forbidden)]
    public async Task Any_Other_Answer_Throws_So_The_Bus_Retries(HttpStatusCode status)
    {
        var sender = Sender(_ => Task.FromResult(new HttpResponseMessage(status)));

        var ex = await Assert.ThrowsAsync<HttpRequestException>(() => sender.SendAsync(Device(), Message, CancellationToken.None));
        Assert.Equal(status, ex.StatusCode);
    }

    [Theory]
    [InlineData("https://intranet.corp.example/push")]
    [InlineData("https://fcm.googleapis.com.evil.example/fcm/send/x")]
    [InlineData("https://push.apple.com.evil.example/x")]
    [InlineData("http://fcm.googleapis.com/fcm/send/x")]
    [InlineData("https://fcm.googleapis.com:8443/fcm/send/x")]
    public async Task An_Endpoint_Off_The_Push_Service_List_Is_Never_Called_And_Counts_As_Gone(string endpoint)
    {
        var called = false;
        var sender = Sender(_ =>
        {
            called = true;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Created));
        });

        Assert.Equal(PushDelivery.Gone, await sender.SendAsync(Device(endpoint), Message, CancellationToken.None));
        Assert.False(called);
    }

    [Fact]
    public async Task Keys_That_Are_Not_A_Browsers_Count_As_Gone_Without_A_Call()
    {
        var called = false;
        var sender = Sender(_ =>
        {
            called = true;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Created));
        });
        var notOnTheCurve = Base64Url.Encode([4, .. new byte[64]]);

        Assert.Equal(PushDelivery.Gone, await sender.SendAsync(Device() with { P256dh = notOnTheCurve }, Message, CancellationToken.None));
        Assert.Equal(PushDelivery.Gone, await sender.SendAsync(Device() with { Auth = "short" }, Message, CancellationToken.None));
        Assert.False(called);
    }

    public void Dispose()
    {
        club.Dispose();
        browser.Dispose();
    }

    private string ClubPublic() => Base64Url.Encode(WebPushEncryption.PublicPoint(club.ExportParameters(false)));

    private PushDevice Device(string endpoint = "https://fcm.googleapis.com/fcm/send/abc123") =>
        new(Guid.NewGuid(), endpoint, Base64Url.Encode(WebPushEncryption.PublicPoint(browser.ExportParameters(false))), Base64Url.Encode(auth));

    private WebPushSender Sender(Func<HttpRequestMessage, Task<HttpResponseMessage>> answer)
    {
        var options = new WebPushOptions
        {
            PublicKey = ClubPublic(),
            PrivateKey = Base64Url.Encode(club.ExportParameters(true).D),
            Subject = "mailto:admin@earlyeagles.club",
        };
#pragma warning disable CA2000 // The client owns the handler.
        return new WebPushSender(new HttpClient(new Stub(answer)), Options.Create(options), new FixedTime(Now), NullLogger<WebPushSender>.Instance);
#pragma warning restore CA2000
    }

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class Stub(Func<HttpRequestMessage, Task<HttpResponseMessage>> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => answer(request);
    }
}
