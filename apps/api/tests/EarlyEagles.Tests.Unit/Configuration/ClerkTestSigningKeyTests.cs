using System.Security.Cryptography;
using System.Text.Json;
using EarlyEagles.Api.Authentication;
using EarlyEagles.Infrastructure;
using EarlyEagles.Infrastructure.Identity;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace EarlyEagles.Tests.Unit.Configuration;

// P1-029.1 — the journey test's own signing key is trusted only in the Testing
// environment, only with an issuer, and only as a public RSA key. Anywhere
// else the API refuses to start, and the bearer setup ignores the key anyway.
public class ClerkTestSigningKeyTests
{
    private const string Issuer = "https://journey.clerk.test";
    private const string Setting = "Clerk:TestSigningKey";

    public static TheoryData<string> NotAPublicRsaKey()
    {
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var point = ec.ExportParameters(includePrivateParameters: false).Q;
        var ecJwk = JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["kty"] = "EC",
            ["crv"] = "P-256",
            ["x"] = Base64UrlEncoder.Encode(point.X),
            ["y"] = Base64UrlEncoder.Encode(point.Y),
        });
        return new()
        {
            PrivateJwk(),
            ecJwk,
            """{"kty":"RSA","e":"AQAB"}""",
            """{"kty":"RSA","n":"sXch"}""",
            """{"kty":"oct","k":"c2VjcmV0"}""",
            "{}",
            "not json",
            "[1,2,3]",
        };
    }

    [Fact]
    public void A_Public_Rsa_Key_With_An_Issuer_Passes_In_Testing()
    {
        Validate(ClerkOptions.TestingEnvironment, Settings(PublicJwk()));
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Staging")]
    [InlineData("Development")]
    [InlineData("testing-other")]
    public void The_Key_Stops_Startup_In_Any_Other_Environment(string environment)
    {
        var exception = Assert.Throws<OptionsValidationException>(() => Validate(environment, Settings(PublicJwk())));

        Assert.Contains(Setting, exception.Message, StringComparison.Ordinal);
        Assert.Contains($"'{environment}'", exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void No_Key_Passes_In_Production()
    {
        Validate("Production", new() { ["Clerk:Issuer"] = Issuer });
    }

    [Fact]
    public void The_Key_Without_An_Issuer_Stops_Startup()
    {
        var exception = Assert.Throws<OptionsValidationException>(
            () => Validate(ClerkOptions.TestingEnvironment, new() { [Setting] = PublicJwk() }));

        Assert.Contains("Clerk:Issuer", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [MemberData(nameof(NotAPublicRsaKey))]
    public void Anything_But_A_Public_Rsa_Key_Stops_Startup(string value)
    {
        var exception = Assert.Throws<OptionsValidationException>(() => Validate(ClerkOptions.TestingEnvironment, Settings(value)));

        Assert.Contains(Setting, exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_Bearer_Setup_Trusts_The_Key_In_Testing()
    {
        var options = Configure(ClerkOptions.TestingEnvironment, PublicJwk(keyId: "journey"));

        var manager = Assert.IsAssignableFrom<Microsoft.IdentityModel.Protocols.IConfigurationManager<Microsoft.IdentityModel.Protocols.OpenIdConnect.OpenIdConnectConfiguration>>(options.ConfigurationManager);
        var configuration = await manager.GetConfigurationAsync(CancellationToken.None);
        Assert.Equal(Issuer, configuration.Issuer);
        Assert.Equal("journey", Assert.Single(configuration.SigningKeys).KeyId);
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Development")]
    public void The_Bearer_Setup_Ignores_The_Key_Outside_Testing(string environment)
    {
        // Startup validation already refuses this; the setup doesn't rely on it.
        var options = Configure(environment, PublicJwk());

        Assert.Null(options.ConfigurationManager);
        Assert.Equal(Issuer, options.Authority);
    }

    private static Dictionary<string, string?> Settings(string key) => new()
    {
        ["Clerk:Issuer"] = Issuer,
        ["Clerk:AuthorizedParties:0"] = "http://journey.localhost:3100",
        [Setting] = key,
    };

    private static string PublicJwk(string keyId = "journey-key")
    {
        using var rsa = RSA.Create(2048);
        return Jwk(rsa.ExportParameters(includePrivateParameters: false), keyId);
    }

    private static string PrivateJwk()
    {
        using var rsa = RSA.Create(2048);
        return Jwk(rsa.ExportParameters(includePrivateParameters: true), "journey-private");
    }

    private static string Jwk(RSAParameters parameters, string keyId)
    {
        var jwk = new Dictionary<string, string>
        {
            ["kty"] = "RSA",
            ["kid"] = keyId,
            ["n"] = Base64UrlEncoder.Encode(parameters.Modulus),
            ["e"] = Base64UrlEncoder.Encode(parameters.Exponent),
        };
        if (parameters.D is not null)
        {
            jwk["d"] = Base64UrlEncoder.Encode(parameters.D);
            jwk["p"] = Base64UrlEncoder.Encode(parameters.P);
            jwk["q"] = Base64UrlEncoder.Encode(parameters.Q);
        }

        return JsonSerializer.Serialize(jwk);
    }

    private static void Validate(string environment, Dictionary<string, string?> settings)
    {
        using var provider = Build(environment, settings);
        provider.GetRequiredService<IStartupValidator>().Validate();
    }

    private static JwtBearerOptions Configure(string environment, string key)
    {
        var clerk = new ClerkOptions { Issuer = Issuer, TestSigningKey = key };
        var setup = new ClerkJwtBearerOptionsSetup(Options.Create(clerk), new FakeEnvironment(environment));
        var options = new JwtBearerOptions();
        setup.Configure(JwtBearerDefaults.AuthenticationScheme, options);
        return options;
    }

    private static ServiceProvider Build(string environment, Dictionary<string, string?> settings)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSingleton<IHostEnvironment>(new FakeEnvironment(environment));
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(settings).Build());
        services.AddClerkAuthentication();
        return services.BuildServiceProvider();
    }

    private sealed class FakeEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;

        public string ApplicationName { get; set; } = "EarlyEagles.Api";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
