using System.Security.Cryptography;
using EarlyEagles.Application.Abstractions.Notifications;
using EarlyEagles.Infrastructure;
using EarlyEagles.Infrastructure.Notifications;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Tests.Unit.Notifications;

// P1-026.3 — which IPushSender the host gets, and which WebPush settings stop it.
public class PushSenderRegistrationTests
{
    private const string Subject = "mailto:admin@earlyeagles.club";

    [Fact]
    public void Without_A_Private_Key_The_Logging_Sender_Is_Registered()
    {
        using var provider = Build([]);

        Assert.IsType<LoggingPushSender>(provider.GetRequiredService<IPushSender>());
    }

    [Fact]
    public void With_A_Matching_Key_Pair_The_Web_Push_Sender_Is_Registered()
    {
        var (publicKey, privateKey) = NewPair();
        using var provider = Build(new() { ["WebPush:PublicKey"] = publicKey, ["WebPush:PrivateKey"] = privateKey, ["WebPush:Subject"] = Subject });

        Assert.IsType<WebPushSender>(provider.GetRequiredService<IPushSender>());
    }

    [Fact]
    public void Halves_From_Two_Different_Pairs_Fail_Validation()
    {
        var (publicKey, _) = NewPair();
        var (_, privateKey) = NewPair();

        AssertInvalid(new() { ["WebPush:PublicKey"] = publicKey, ["WebPush:PrivateKey"] = privateKey, ["WebPush:Subject"] = Subject }, "matching P-256 key pair");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("not a key")]
    [InlineData("BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")]
    public void A_Missing_Or_Malformed_Public_Key_Fails_Validation(string? publicKey)
    {
        var (_, privateKey) = NewPair();

        AssertInvalid(new() { ["WebPush:PublicKey"] = publicKey, ["WebPush:PrivateKey"] = privateKey, ["WebPush:Subject"] = Subject }, "matching P-256 key pair");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("admin@earlyeagles.club")]
    [InlineData("http://earlyeagles.club/contact")]
    [InlineData("mailto:")]
    public void A_Key_Without_A_Contact_Subject_Fails_Validation(string? subject)
    {
        var (publicKey, privateKey) = NewPair();

        AssertInvalid(new() { ["WebPush:PublicKey"] = publicKey, ["WebPush:PrivateKey"] = privateKey, ["WebPush:Subject"] = subject }, "WebPush:Subject");
    }

    [Theory]
    [InlineData("mailto:admin@earlyeagles.club")]
    [InlineData("https://earlyeagles.club/contact")]
    public void Mailto_And_Https_Subjects_Are_Valid(string subject) => Assert.True(WebPushOptions.IsValidSubject(subject));

    private static (string PublicKey, string PrivateKey) NewPair()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var parameters = key.ExportParameters(true);
        return (Base64Url.Encode(WebPushEncryption.PublicPoint(parameters)), Base64Url.Encode(parameters.D));
    }

    private static void AssertInvalid(Dictionary<string, string?> settings, string expected)
    {
        using var provider = Build(settings);

        var ex = Assert.Throws<OptionsValidationException>(() => provider.GetRequiredService<IOptions<WebPushOptions>>().Value);
        Assert.Contains(expected, ex.Message, StringComparison.Ordinal);
    }

    private static ServiceProvider Build(Dictionary<string, string?> settings)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(settings).Build());
        return services.BuildServiceProvider();
    }
}
