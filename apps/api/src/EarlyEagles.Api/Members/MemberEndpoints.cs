using EarlyEagles.Api.Authentication;
using EarlyEagles.Api.FeatureFlags;
using EarlyEagles.Application.FeatureFlags;
using EarlyEagles.Application.Members;
using Mediator;
using Microsoft.AspNetCore.Http.HttpResults;

namespace EarlyEagles.Api.Members;

/// <summary>
/// The club's member directory, behind the sessions flag with the rest of
/// Phase 1: 404 while it is off for this club, 401 without a token, 403 for a
/// signed-in user who isn't a member of this club.
/// </summary>
public static class MemberEndpoints
{
    public const string Route = "/members";

    public static IEndpointRouteBuilder MapMemberEndpoints(this IEndpointRouteBuilder routes)
    {
        ArgumentNullException.ThrowIfNull(routes);

        // P1-018.1: any member lists the club's members.
        routes
            .MapGet(Route, ListMembers)
            .RequireAuthorization(TenantPolicies.Member)
            .RequireFeature(FeatureNames.Sessions)
            .WithName("ListMembers")
            .WithTags("Members");

        return routes;
    }

    private static async Task<Ok<IReadOnlyList<MemberDirectoryEntry>>> ListMembers(ISender sender, CancellationToken cancellationToken) =>
        TypedResults.Ok(await sender.Send(new ListMembersQuery(), cancellationToken));
}
