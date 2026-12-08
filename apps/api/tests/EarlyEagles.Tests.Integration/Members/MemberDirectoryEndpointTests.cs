using System.Net;
using System.Net.Http.Json;
using EarlyEagles.Domain.Tenants;
using EarlyEagles.Tests.Integration.Persistence;
using EarlyEagles.Tests.Integration.Sessions;
using Microsoft.EntityFrameworkCore;

namespace EarlyEagles.Tests.Integration.Members;

// P1-018.1 — any member lists the club's members: name, avatar, role, never
// another club's. Other tests add members to Iota and Kappa too, so these look
// only at their own.
[Collection(PostgresCollectionDefinition.Name)]
public sealed class MemberDirectoryEndpointTests : IAsyncLifetime
{
    private const string Route = "/members";

    private readonly PostgresFixture fixture;

    public MemberDirectoryEndpointTests(PostgresFixture fixture) => this.fixture = fixture;

    public async Task InitializeAsync()
    {
        await SessionApi.SeedClubsAsync(fixture);

        await using (var iota = SessionApi.Iota(fixture))
        {
            if (!await iota.TenantMembers.AnyAsync(m => m.ClerkUserId == "user_dir_admin"))
            {
                iota.TenantMembers.AddRange(
                    Member(SessionApi.IotaTenantId, "user_dir_admin", "Dir Zubair", TenantMemberRole.TenantAdmin, "https://img.clerk.com/zubair.png"),
                    Member(SessionApi.IotaTenantId, "user_dir_plain", "dir Ahsan", TenantMemberRole.Member, null),
                    Member(SessionApi.IotaTenantId, "user_dir_unnamed", null, TenantMemberRole.Member, null));
                await iota.SaveChangesAsync();
            }
        }

        await using var kappa = SessionApi.Kappa(fixture);
        if (!await kappa.TenantMembers.AnyAsync(m => m.ClerkUserId == "user_dir_kappa"))
        {
            kappa.TenantMembers.Add(Member(SessionApi.KappaTenantId, "user_dir_kappa", "Dir Kappa Only", TenantMemberRole.Member, null));
            await kappa.SaveChangesAsync();
        }
    }

    public Task DisposeAsync() => Task.CompletedTask;

    [Theory]
    [InlineData("Development")]
    [InlineData("Production")]
    public async Task A_Member_Sees_Every_Member_By_Name_With_Avatar_And_Role(string environment)
    {
        using var api = new SessionApi(fixture, environment);

        var members = await api.Client().GetFromJsonAsync<List<EntryDto>>(new Uri(Route, UriKind.Relative));

        var mine = members!.Where(m => m.ClerkUserId.StartsWith("user_dir_", StringComparison.Ordinal)).ToList();

        // Case-insensitive by name ("dir Ahsan" before "Dir Zubair"; a case-sensitive sort flips them), unnamed last.
        Assert.Equal(["user_dir_plain", "user_dir_admin", "user_dir_unnamed"], mine.Select(m => m.ClerkUserId));
        Assert.Equal(new EntryDto("user_dir_admin", "Dir Zubair", "https://img.clerk.com/zubair.png", "TenantAdmin"), mine[1]);
        Assert.Equal("Member", mine[0].Role);
        Assert.Null(mine[2].DisplayName);
    }

    [Fact]
    public async Task Another_Clubs_Members_Never_Appear()
    {
        using var api = new SessionApi(fixture);

        var members = await api.Client().GetFromJsonAsync<List<EntryDto>>(new Uri(Route, UriKind.Relative));

        Assert.DoesNotContain(members!, m => m.ClerkUserId == "user_dir_kappa");
    }

    [Fact]
    public async Task Another_Clubs_Member_Sees_Only_Their_Own_Club()
    {
        using var api = new SessionApi(fixture);

        var members = await api.Client(organization: SessionApi.KappaOrg, slug: SessionApi.KappaSlug)
            .GetFromJsonAsync<List<EntryDto>>(new Uri(Route, UriKind.Relative));

        Assert.Contains(members!, m => m.ClerkUserId == "user_dir_kappa");
        Assert.DoesNotContain(members!, m => m.ClerkUserId.StartsWith("user_dir_", StringComparison.Ordinal) && m.ClerkUserId != "user_dir_kappa");
    }

    [Fact]
    public async Task The_Response_Carries_No_Email()
    {
        await using (var iota = SessionApi.Iota(fixture))
        {
            var member = await iota.TenantMembers.SingleAsync(m => m.ClerkUserId == "user_dir_plain");
            member.UpdateProfile(member.DisplayName, "ahsan@example.com", null);
            await iota.SaveChangesAsync();
        }

        using var api = new SessionApi(fixture);

        var body = await api.Client().GetStringAsync(new Uri(Route, UriKind.Relative));

        Assert.DoesNotContain("ahsan@example.com", body, StringComparison.Ordinal);
        Assert.DoesNotContain("email", body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task A_Member_Of_Another_Club_On_This_Clubs_Address_Gets_403()
    {
        using var api = new SessionApi(fixture);

        var response = await api.Client(organization: SessionApi.KappaOrg).GetAsync(new Uri(Route, UriKind.Relative));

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

        var response = await api.Client(organization: SessionApi.KappaOrg, slug: SessionApi.KappaSlug).GetAsync(new Uri(Route, UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private static TenantMember Member(Guid tenantId, string userId, string? name, TenantMemberRole role, string? imageUrl)
    {
        var member = TenantMember.Create(tenantId, userId, role);
        member.UpdateProfile(name, null, imageUrl);
        return member;
    }

    private sealed record EntryDto(string ClerkUserId, string? DisplayName, string? ImageUrl, string Role);
}
