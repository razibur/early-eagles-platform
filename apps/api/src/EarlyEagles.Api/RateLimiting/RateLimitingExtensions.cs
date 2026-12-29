using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace EarlyEagles.Api.RateLimiting;

/// <summary>
/// Per-visitor limits on the anonymous endpoints (P2-010.6), with ASP.NET
/// Core's rate limiter. A rejected call gets <c>429 Too Many Requests</c> as
/// ProblemDetails, with <c>Retry-After</c>.
/// </summary>
public static class RateLimitingExtensions
{
    /// <summary>The policy on <c>GET /slugs/{slug}</c>.</summary>
    public const string SlugCheckPolicy = "slug-check";

    public static IServiceCollection AddEarlyEaglesRateLimiting(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<RateLimitOptions>()
            .Bind(configuration.GetSection(RateLimitOptions.SectionName))
            .Validate(
                options => options.SlugCheckPermitLimit > 0 && options.SlugCheckWindowSeconds > 0,
                $"{RateLimitOptions.SectionName}: the slug check's permit limit and window must be positive.")
            .ValidateOnStart();

        services.AddRateLimiter(limiter =>
        {
            limiter.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            limiter.AddPolicy(SlugCheckPolicy, context =>
            {
                var options = context.RequestServices.GetRequiredService<IOptions<RateLimitOptions>>().Value;
                return RateLimitPartition.GetFixedWindowLimiter(
                    VisitorOf(context),
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = options.SlugCheckPermitLimit,
                        Window = TimeSpan.FromSeconds(options.SlugCheckWindowSeconds),
                        QueueLimit = 0,
                    });
            });
            limiter.OnRejected = async (rejected, cancellationToken) =>
            {
                var http = rejected.HttpContext;
                if (rejected.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                {
                    http.Response.Headers.RetryAfter = ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                }

                await http.RequestServices.GetRequiredService<IProblemDetailsService>().WriteAsync(new ProblemDetailsContext
                {
                    HttpContext = http,
                    ProblemDetails =
                    {
                        Status = StatusCodes.Status429TooManyRequests,
                        Title = "Too many requests",
                        Detail = "Slow down and try again in a minute.",
                    },
                }).ConfigureAwait(false);
            };
        });

        return services;
    }

    /// <summary>The partition: the visitor's address, or one shared bucket when there is none.</summary>
    public static string VisitorOf(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        return context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    }
}
