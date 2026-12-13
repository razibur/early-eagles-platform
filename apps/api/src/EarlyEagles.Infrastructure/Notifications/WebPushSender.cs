using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using EarlyEagles.Application.Abstractions.Notifications;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Infrastructure.Notifications;

/// <summary>
/// <see cref="IPushSender"/> over the Web Push protocol (RFC 8030, P1-026.3):
/// the message as <c>sw.js</c> reads it (JSON <c>{ title, body, url, tag }</c>),
/// encrypted for the browser (<see cref="WebPushEncryption"/>) and signed with
/// the club's VAPID key (<see cref="VapidToken"/>).
/// </summary>
/// <remarks>
/// <list type="bullet">
///   <item>201 / 200 / 202: delivered. 404 / 410: gone, so the caller prunes it.</item>
///   <item>An endpoint off the push-service list (<see cref="PushServiceHosts"/>) or keys that
///   don't decode are never sent to and count as gone: the row is useless.</item>
///   <item>Anything else (429, 5xx, 413, 400, a network error) throws, so the bus retries.</item>
/// </list>
/// </remarks>
public sealed class WebPushSender : IPushSender, IDisposable
{
    /// <summary>How long a push service keeps an undelivered push: a phone off for the evening still gets it.</summary>
    public static readonly TimeSpan TimeToLive = TimeSpan.FromHours(24);

    private static readonly JsonSerializerOptions PayloadOptions = new(JsonSerializerDefaults.Web);

    private readonly HttpClient client;
    private readonly WebPushOptions options;
    private readonly TimeProvider timeProvider;
    private readonly ILogger<WebPushSender> logger;
    private readonly ECDsa signingKey;

    public WebPushSender(HttpClient client, IOptions<WebPushOptions> options, TimeProvider timeProvider, ILogger<WebPushSender> logger)
    {
        ArgumentNullException.ThrowIfNull(options);

        this.client = client;
        this.options = options.Value;
        this.timeProvider = timeProvider;
        this.logger = logger;
        signingKey = this.options.TryCreateSigningKey()
            ?? throw new InvalidOperationException($"{WebPushOptions.SectionName}:{nameof(WebPushOptions.PublicKey)} and {nameof(WebPushOptions.PrivateKey)} must be a matching P-256 key pair.");
    }

    public async Task<PushDelivery> SendAsync(PushDevice device, PushMessage message, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(device);
        ArgumentNullException.ThrowIfNull(message);

        var browserKey = Base64Url.TryDecode(device.P256dh);
        var authSecret = Base64Url.TryDecode(device.Auth);
        if (!Uri.TryCreate(device.Endpoint, UriKind.Absolute, out var endpoint)
            || !PushServiceHosts.IsAllowed(endpoint)
            || browserKey is not { Length: 65 }
            || browserKey[0] != 0x04
            || authSecret is not { Length: 16 })
        {
            WebPushSenderLog.Refused(logger, device.SubscriptionId);
            return PushDelivery.Gone;
        }

        var payload = JsonSerializer.SerializeToUtf8Bytes(new { title = message.Title, body = message.Body, url = message.Url, tag = message.Tag }, PayloadOptions);
        byte[] body;
        try
        {
            body = WebPushEncryption.Encrypt(payload, browserKey, authSecret);
        }
        catch (Exception exception) when (exception is CryptographicException or PlatformNotSupportedException)
        {
            // Not a point on the curve: no browser made this. Windows (CNG)
            // reports that as PlatformNotSupportedException, Linux as a
            // CryptographicException.
            WebPushSenderLog.Refused(logger, device.SubscriptionId);
            return PushDelivery.Gone;
        }

        using var request = new HttpRequestMessage(HttpMethod.Post, endpoint) { Content = new ByteArrayContent(body) };
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        request.Content.Headers.ContentEncoding.Add("aes128gcm");
        request.Headers.Add("TTL", ((int)TimeToLive.TotalSeconds).ToString(System.Globalization.CultureInfo.InvariantCulture));
        request.Headers.Add("Urgency", "normal");
        var token = VapidToken.Create(endpoint, options.Subject!, signingKey, timeProvider.GetUtcNow());
        request.Headers.Authorization = new AuthenticationHeaderValue("vapid", VapidToken.AuthorizationValue(token, options.PublicKey!.Trim()));

        using var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
        switch (response.StatusCode)
        {
            case HttpStatusCode.Created or HttpStatusCode.OK or HttpStatusCode.Accepted:
                return PushDelivery.Delivered;
            case HttpStatusCode.NotFound or HttpStatusCode.Gone:
                WebPushSenderLog.Gone(logger, device.SubscriptionId, (int)response.StatusCode);
                return PushDelivery.Gone;
            default:
                throw new HttpRequestException(
                    $"Push service {endpoint.Host} answered {(int)response.StatusCode} for subscription {device.SubscriptionId}.",
                    inner: null,
                    response.StatusCode);
        }
    }

    public void Dispose() => signingKey.Dispose();
}
