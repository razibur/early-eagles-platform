using EarlyEagles.Infrastructure.Identity;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace EarlyEagles.Api.Authentication;

/// <summary>
/// <see cref="ClerkOptions.TestSigningKey"/> (P1-029.1): the journey test's
/// own signing key, trusted in place of Clerk's. Allowed only in the
/// <see cref="ClerkOptions.TestingEnvironment"/> environment, so a stray
/// setting in staging or production stops the API at startup instead of
/// letting anyone holding that key sign in as anyone.
/// </summary>
public sealed class ClerkTestSigningKey : IValidateOptions<ClerkOptions>
{
    private const string Setting = $"{ClerkOptions.SectionName}:{nameof(ClerkOptions.TestSigningKey)}";

    private readonly IHostEnvironment environment;

    public ClerkTestSigningKey(IHostEnvironment environment) => this.environment = environment;

    /// <summary>True when the API runs where a test signing key may be trusted.</summary>
    public static bool IsAllowedIn(IHostEnvironment environment) =>
        environment.IsEnvironment(ClerkOptions.TestingEnvironment);

    /// <summary>
    /// Reads <paramref name="json"/> as an RSA public JWK. False for anything
    /// else: not JSON, another key type, missing modulus or exponent, or a key
    /// with its private half (which has no business in configuration).
    /// </summary>
    public static bool TryRead(string json, out JsonWebKey key)
    {
        key = null!;
        try
        {
            var candidate = new JsonWebKey(json);
            if (candidate.Kty != JsonWebAlgorithmsKeyTypes.RSA
                || string.IsNullOrEmpty(candidate.N)
                || string.IsNullOrEmpty(candidate.E)
                || candidate.HasPrivateKey
                || !string.IsNullOrEmpty(candidate.D)
                || !string.IsNullOrEmpty(candidate.P)
                || !string.IsNullOrEmpty(candidate.Q))
            {
                return false;
            }

            key = candidate;
            return true;
        }
        catch (ArgumentException)
        {
            return false;
        }
        catch (System.Text.Json.JsonException)
        {
            return false;
        }
    }

    public ValidateOptionsResult Validate(string? name, ClerkOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        if (string.IsNullOrEmpty(options.TestSigningKey))
        {
            return ValidateOptionsResult.Success;
        }

        if (!IsAllowedIn(environment))
        {
            return ValidateOptionsResult.Fail(
                $"{Setting} is for the journey test only and is refused in the '{environment.EnvironmentName}' environment (allowed only in '{ClerkOptions.TestingEnvironment}').");
        }

        if (string.IsNullOrEmpty(options.Issuer))
        {
            return ValidateOptionsResult.Fail($"{Setting} needs {ClerkOptions.SectionName}:{nameof(ClerkOptions.Issuer)}, the issuer its tokens carry.");
        }

        return TryRead(options.TestSigningKey, out _)
            ? ValidateOptionsResult.Success
            : ValidateOptionsResult.Fail($"{Setting} must be an RSA public key as a JWK (kty RSA, n and e, no private parts).");
    }
}
