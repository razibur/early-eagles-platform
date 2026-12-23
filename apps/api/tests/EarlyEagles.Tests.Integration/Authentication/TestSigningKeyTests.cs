using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using EarlyEagles.Api.Authentication;
using EarlyEagles.Infrastructure.Identity;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.IdentityModel.Tokens;

namespace EarlyEagles.Tests.Integration.Authentication;

// P1-029.1 — in the Testing environment the API trusts the journey test's own
// signing key, given as a public JWK in Clerk:TestSigningKey, instead of
// discovering Clerk's. Nothing else about token checking changes: the issuer,
// lifetime and azp rules still apply. No test double is involved here; the
// key reaches the real bearer setup through configuration alone.
public sealed class TestSigningKeyTests
{
    private const string Issuer = "https://journey.clerk.test";
    private const string Origin = "http://early-eagles.localhost:3100";
    private const string UserId = "user_journeyMember";
    private const string SessionId = "sess_journeyMember";

    private static readonly RsaSecurityKey JourneyKey = ClerkTestTokens.NewKey("journey-key");

    [Fact]
    public async Task A_Token_Signed_With_The_Configured_Key_Is_Accepted()
    {
        using var factory = new TestingFactory();

        var response = await SendAsync(factory, Token());

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<MeResponse>();
        Assert.Equal(UserId, body!.UserId);
        Assert.Equal(SessionId, body.SessionId);
    }

    [Fact]
    public async Task A_Token_Signed_With_Another_Key_Is_Unauthorized()
    {
        using var factory = new TestingFactory();

        var response = await SendAsync(factory, Token(key: ClerkTestTokens.NewKey("journey-key")));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task The_Other_Checks_Still_Apply()
    {
        using var factory = new TestingFactory();

        var otherIssuer = await SendAsync(factory, Token(issuer: "https://other.clerk.test"));
        var otherOrigin = await SendAsync(factory, Token(azp: "https://evil.example"));
        var expired = await SendAsync(factory, Token(notBefore: DateTime.UtcNow.AddMinutes(-10), expires: DateTime.UtcNow.AddMinutes(-5)));

        Assert.Equal(HttpStatusCode.Unauthorized, otherIssuer.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, otherOrigin.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, expired.StatusCode);
    }

    private static string Token(
        string issuer = Issuer,
        string? azp = Origin,
        RsaSecurityKey? key = null,
        DateTime? notBefore = null,
        DateTime? expires = null) =>
        ClerkTestTokens.Create(UserId, SessionId, issuer, azp, key ?? JourneyKey, notBefore: notBefore, expires: expires);

    private static Task<HttpResponseMessage> SendAsync(WebApplicationFactory<Program> factory, string token)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, MeEndpoints.Route);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return factory.CreateClient().SendAsync(request);
    }

    private static string PublicJwk(RsaSecurityKey key)
    {
        var parameters = key.Rsa.ExportParameters(includePrivateParameters: false);
        return JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["kty"] = "RSA",
            ["kid"] = key.KeyId,
            ["n"] = Base64UrlEncoder.Encode(parameters.Modulus),
            ["e"] = Base64UrlEncoder.Encode(parameters.Exponent),
        });
    }

    private sealed class TestingFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(ClerkOptions.TestingEnvironment);
            builder.UseSetting("Clerk:Issuer", Issuer);
            builder.UseSetting("Clerk:AuthorizedParties:0", Origin);
            builder.UseSetting("Clerk:TestSigningKey", PublicJwk(JourneyKey));
        }
    }
}
