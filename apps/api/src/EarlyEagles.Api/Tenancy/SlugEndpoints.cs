using EarlyEagles.Api.RateLimiting;
using EarlyEagles.Application.Tenants;
using Mediator;
using Microsoft.AspNetCore.Http.HttpResults;

namespace EarlyEagles.Api.Tenancy;

/// <summary>
/// <c>GET /slugs/{slug}</c> (P2-010.4): can a new club have this subdomain?
/// Anonymous and tenant-agnostic, because sign-up asks before any club or
/// account exists. It says only free, invalid, reserved or taken, plus a
/// free slug to offer. "Taken" reveals nothing a visitor couldn't learn by
/// opening the address. Pass a club's name (URL-encoded) to get a slug built
/// from it. Limited per visitor (P2-010.6).
/// </summary>
public static class SlugEndpoints
{
    public const string Route = "/slugs";

    public static IEndpointRouteBuilder MapSlugEndpoints(this IEndpointRouteBuilder routes)
    {
        ArgumentNullException.ThrowIfNull(routes);

        routes
            .MapGet($"{Route}/{{slug}}", CheckAsync)
            .AllowAnonymous()
            .RequireRateLimiting(RateLimitingExtensions.SlugCheckPolicy)
            .WithName("CheckSlug")
            .WithTags("Sign-up");

        return routes;
    }

    private static async Task<Ok<SlugCheckResponse>> CheckAsync(string slug, ISender sender, CancellationToken cancellationToken)
    {
        var check = await sender.Send(new CheckSlugQuery(slug), cancellationToken).ConfigureAwait(false);
        return TypedResults.Ok(new SlugCheckResponse(slug, check.Status, check.Suggestion));
    }
}
