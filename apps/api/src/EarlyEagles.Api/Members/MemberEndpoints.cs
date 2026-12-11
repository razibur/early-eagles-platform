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
/// signed-in user who isn't a member of this club. <c>/members/notifications</c>
/// is for the club's admins only (403 for a plain member).
/// </summary>
public static class MemberEndpoints
{
    public const string Route = "/members";
    public const string NotificationsRoute = Route + "/notifications";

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

        // P1-036.1: a tenant admin sees who can get the club's notifications.
        // Members don't: whether someone can be reached is the admin's business.
        routes
            .MapGet(NotificationsRoute, ListNotificationStatus)
            .RequireAuthorization(TenantPolicies.Admin)
            .RequireFeature(FeatureNames.Sessions)
            .WithName("ListMemberNotificationStatus")
            .WithTags("Members");

        return routes;
    }

    private static async Task<Ok<IReadOnlyList<MemberDirectoryEntry>>> ListMembers(ISender sender, CancellationToken cancellationToken) =>
        TypedResults.Ok(await sender.Send(new ListMembersQuery(), cancellationToken));

    private static async Task<Ok<IReadOnlyList<MemberNotificationStatus>>> ListNotificationStatus(ISender sender, CancellationToken cancellationToken) =>
        TypedResults.Ok(await sender.Send(new ListNotificationStatusQuery(), cancellationToken));
}
