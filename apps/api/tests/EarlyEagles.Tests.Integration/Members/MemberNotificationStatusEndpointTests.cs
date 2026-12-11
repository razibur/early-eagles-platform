using System.Net;
using System.Net.Http.Json;
using EarlyEagles.Domain.Notifications;
using EarlyEagles.Domain.Tenants;
using EarlyEagles.Tests.Integration.Persistence;
using EarlyEagles.Tests.Integration.Sessions;
using Microsoft.EntityFrameworkCore;

namespace EarlyEagles.Tests.Integration.Members;

// P1-036.1 — an admin sees, per member, how many browsers can get the club's
// notifications. Members can't see it; another club's subscriptions never
// count. Other tests add members to Iota and Kappa too, so these look only at
// their own.
[Collection(PostgresCollectionDefinition.Name)]
public sealed class MemberNotificationStatusEndpointTests : IAsyncLifetime
{
    private const string Route = "/members/notifications";
    private const string Key = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
    private const string Secret = "tBHItJI5svbpez7KI4CCXg";

    private readonly PostgresFixture fixture;

    public MemberNotificationStatusEndpointTests(PostgresFixture fixture) => this.fixture = fixture;

    public async Task InitializeAsync()
    {
        await SessionApi.SeedClubsAsync(fixture);

        await using (var iota = SessionApi.Iota(fixture))
        {
            // user_notif_left's browser stays subscribed after they left the club: it counts for nobody.
            if (!await iota.TenantMembers.AnyAsync(m => m.ClerkUserId == "user_notif_phone_and_laptop"))
            {
                iota.TenantMembers.AddRange(
                    Member(SessionApi.IotaTenantId, "user_notif_phone_and_laptop", "Notif Bilal"),
                    Member(SessionApi.IotaTenantId, "user_notif_none", "notif Arif"),
                    Member(SessionApi.IotaTenantId, "user_notif_unnamed", null));
                iota.PushSubscriptions.AddRange(
                    Subscription(SessionApi.IotaTenantId, "user_notif_phone_and_laptop", "iota-phone"),
                    Subscription(SessionApi.IotaTenantId, "user_notif_phone_and_laptop", "iota-laptop"),
                    Subscription(SessionApi.IotaTenantId, "user_notif_left", "iota-left"));
                await iota.SaveChangesAsync();
            }
        }

        // Arif also belongs to Kappa and turned notifications on there only.
        await using var kappa = SessionApi.Kappa(fixture);
        if (!await kappa.PushSubscriptions.AnyAsync(s => s.ClerkUserId == "user_notif_none"))
        {
            kappa.TenantMembers.Add(Member(SessionApi.KappaTenantId, "user_notif_none", "notif Arif"));
            kappa.PushSubscriptions.Add(Subscription(SessionApi.KappaTenantId, "user_notif_none", "kappa-arif"));
            await kappa.SaveChangesAsync();
        }
    }

    public Task DisposeAsync() => Task.CompletedTask;

    [Theory]
    [InlineData("Development")]
    [InlineData("Production")]
    public async Task An_Admin_Sees_Each_Members_Devices_In_Directory_Order(string environment)
    {
        using var api = new SessionApi(fixture, environment);

        var rows = await api.Client("admin").GetFromJsonAsync<List<RowDto>>(new Uri(Route, UriKind.Relative));

        var mine = rows!.Where(r => r.ClerkUserId.StartsWith("user_notif_", StringComparison.Ordinal)).ToList();

        // Case-insensitive by name ("notif Arif" before "Notif Bilal"), unnamed last; someone who left isn't listed.
        Assert.Equal(["user_notif_none", "user_notif_phone_and_laptop", "user_notif_unnamed"], mine.Select(r => r.ClerkUserId));
        Assert.Equal(new RowDto("user_notif_phone_and_laptop", "Notif Bilal", null, 2), mine[1]);
        Assert.Equal(0, mine[2].Devices);
    }

    [Fact]
    public async Task A_Subscription_Made_In_Another_Club_Does_Not_Count()
    {
        using var api = new SessionApi(fixture);

        var rows = await api.Client("admin").GetFromJsonAsync<List<RowDto>>(new Uri(Route, UriKind.Relative));

        Assert.Equal(0, rows!.Single(r => r.ClerkUserId == "user_notif_none").Devices);
    }

    [Fact]
    public async Task The_Other_Clubs_Admin_Sees_Only_Their_Own_Subscriptions()
    {
        using var api = new SessionApi(fixture);

        var rows = await api.Client("admin", organization: SessionApi.KappaOrg, slug: SessionApi.KappaSlug)
            .GetFromJsonAsync<List<RowDto>>(new Uri(Route, UriKind.Relative));

        Assert.Equal(1, rows!.Single(r => r.ClerkUserId == "user_notif_none").Devices);
        Assert.DoesNotContain(rows!, r => r.ClerkUserId == "user_notif_phone_and_laptop");
    }

    [Fact]
    public async Task The_Response_Carries_No_Endpoint_Or_Keys()
    {
        using var api = new SessionApi(fixture);

        var body = await api.Client("admin").GetStringAsync(new Uri(Route, UriKind.Relative));

        Assert.DoesNotContain("fcm.googleapis.com", body, StringComparison.Ordinal);
        Assert.DoesNotContain(Key, body, StringComparison.Ordinal);
        Assert.DoesNotContain(Secret, body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_Plain_Member_Gets_403()
    {
        using var api = new SessionApi(fixture);

        var response = await api.Client().GetAsync(new Uri(Route, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task An_Admin_Of_Another_Club_On_This_Clubs_Address_Gets_403()
    {
        using var api = new SessionApi(fixture);

        var response = await api.Client("admin", organization: SessionApi.KappaOrg).GetAsync(new Uri(Route, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Without_A_Token_Returns_401()
    {
        using var api = new SessionApi(fixture);

        var response = await api.Anonymous().GetAsync(new Uri(Route, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task With_The_Feature_Off_For_The_Club_Returns_404()
    {
        using var api = new SessionApi(fixture, "Production");

        var response = await api.Client("admin", organization: SessionApi.KappaOrg, slug: SessionApi.KappaSlug).GetAsync(new Uri(Route, UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private static TenantMember Member(Guid tenantId, string userId, string? name)
    {
        var member = TenantMember.Create(tenantId, userId, TenantMemberRole.Member);
        member.UpdateProfile(name, null, null);
        return member;
    }

    private static PushSubscription Subscription(Guid tenantId, string userId, string device) =>
        PushSubscription.Create(Guid.CreateVersion7(), tenantId, userId, $"https://fcm.googleapis.com/fcm/send/{device}-{Guid.NewGuid():N}", Key, Secret, DateTimeOffset.UtcNow);

    private sealed record RowDto(string ClerkUserId, string? DisplayName, string? ImageUrl, int Devices);
}
