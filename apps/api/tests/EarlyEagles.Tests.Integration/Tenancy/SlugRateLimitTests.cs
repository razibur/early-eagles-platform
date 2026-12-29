using System.Net;
using EarlyEagles.Api.Tenancy;
using EarlyEagles.Tests.Integration.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;

namespace EarlyEagles.Tests.Integration.Tenancy;

// P2-010.6 — the anonymous subdomain check is limited per visitor. A visitor
// is the address the web app forwards with the proxy key; without the key
// that header is ignored, so it can't be used to dodge the limit. The limit is
// set to 3 here; each test builds its own host, so its counters start at zero.
[Collection(PostgresCollectionDefinition.Name)]
public sealed class SlugRateLimitTests
{
    private const int Limit = 3;
    private const string ProxyKey = "slug-rate-limit-test-proxy-key-0000000";

    private readonly PostgresFixture fixture;

    public SlugRateLimitTests(PostgresFixture fixture) => this.fixture = fixture;

    [Fact]
    public async Task A_Visitor_Over_The_Limit_Gets_429_And_Another_Visitor_Does_Not()
    {
        using var factory = new LimitedFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        for (var call = 0; call < Limit; call++)
        {
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(Check("203.0.113.5", ProxyKey))).StatusCode);
        }

        var refused = await client.SendAsync(Check("203.0.113.5", ProxyKey));
        Assert.Equal(HttpStatusCode.TooManyRequests, refused.StatusCode);
        Assert.Equal("application/problem+json", refused.Content.Headers.ContentType?.MediaType);
        Assert.True(refused.Headers.RetryAfter is not null, "429 without Retry-After");

        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(Check("203.0.113.6", ProxyKey))).StatusCode);
    }

    [Fact]
    public async Task Without_The_Key_A_Claimed_Address_Is_Ignored()
    {
        using var factory = new LimitedFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        // A new "address" on every call, but no key: all of them are one visitor.
        for (var call = 0; call < Limit; call++)
        {
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(Check($"198.51.100.{call + 1}", key: null))).StatusCode);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await client.SendAsync(Check("198.51.100.99", key: null))).StatusCode);
    }

    [Fact]
    public async Task A_Wrong_Key_Does_Not_Make_The_Address_Believed()
    {
        using var factory = new LimitedFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        for (var call = 0; call < Limit; call++)
        {
            await client.SendAsync(Check($"192.0.2.{call + 1}", "a-wrong-key-of-the-right-length-000000"));
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await client.SendAsync(Check("192.0.2.99", "a-wrong-key-of-the-right-length-000000"))).StatusCode);
    }

    [Fact]
    public async Task Other_Endpoints_Are_Not_Limited()
    {
        using var factory = new LimitedFactory(fixture.ConnectionString);
        var client = factory.CreateClient();

        for (var call = 0; call < Limit * 3; call++)
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(new Uri("/health", UriKind.Relative))).StatusCode);
        }
    }

    private static HttpRequestMessage Check(string clientAddress, string? key)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, $"{SlugEndpoints.Route}/some-club");
        request.Headers.Host = "localhost";
        request.Headers.Add(TrustedProxyOptions.ClientAddressHeader, clientAddress);
        if (key is not null)
        {
            request.Headers.Add(TrustedProxyOptions.KeyHeader, key);
            request.Headers.Add(TrustedProxyOptions.ForwardedHostHeader, "localhost");
        }

        return request;
    }

    private sealed class LimitedFactory : WebApplicationFactory<Program>
    {
        private readonly string connectionString;

        public LimitedFactory(string connectionString) => this.connectionString = connectionString;

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("TrustedProxy:Key", ProxyKey);
            builder.UseSetting("RateLimits:SlugCheckPermitLimit", Limit.ToString(System.Globalization.CultureInfo.InvariantCulture));
            builder.UseSetting("RateLimits:SlugCheckWindowSeconds", "60");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<NpgsqlDataSource>();
                services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
            });
        }
    }
}
