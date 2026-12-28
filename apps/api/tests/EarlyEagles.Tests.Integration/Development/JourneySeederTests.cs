using System.Net;
using System.Net.Http.Json;
using EarlyEagles.Api.Authentication;
using EarlyEagles.Application.Payments;
using EarlyEagles.Domain.Sessions;
using EarlyEagles.Domain.Tenants;
using EarlyEagles.Infrastructure.Development;
using EarlyEagles.Infrastructure.Identity;
using EarlyEagles.Tests.Integration.Authentication;
using EarlyEagles.Tests.Integration.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace EarlyEagles.Tests.Integration.Development;

// P1-029.3 — the journey's club, seeded through the API's own registrations in
// the Testing environment, is what the journey needs: the seeded admin is an
// admin and the member a member by their tokens alone, the member owes for
// last Sunday, and next Sunday is open. Tokens are signed with the journey's
// own key (P1-029.1), as the Playwright journey will.
// P1-029.4 — `--seed-journey` first drops and migrates the journey database;
// it refuses any database not named for the journey.
[Collection(PostgresCollectionDefinition.Name)]
public sealed class JourneySeederTests
{
    private const string Issuer = "https://journey.clerk.test";
    private const string Origin = "http://journey.localhost:3100";

    private static readonly RsaSecurityKey JourneyKey = ClerkTestTokens.NewKey("journey-key");
    private static readonly SemaphoreSlim SeedLock = new(1, 1);

    private readonly PostgresFixture fixture;

    public JourneySeederTests(PostgresFixture fixture) => this.fixture = fixture;

    [Fact]
    public async Task The_Club_Has_An_Admin_A_Member_A_Played_Sunday_And_An_Open_One()
    {
        await SeedTwiceAsync();

        await using var db = fixture.CreateContext(JourneySeeder.TenantId, JourneySeeder.TenantSlug);
        var tenant = await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == JourneySeeder.TenantId);
        Assert.Equal(JourneySeeder.ClerkOrganizationId, tenant.ClerkOrganizationId);

        var members = await db.TenantMembers.ToDictionaryAsync(m => m.ClerkUserId, m => m.Role);
        Assert.Equal(
            new Dictionary<string, TenantMemberRole>
            {
                [JourneySeeder.AdminClerkUserId] = TenantMemberRole.TenantAdmin,
                [JourneySeeder.MemberClerkUserId] = TenantMemberRole.Member,
            },
            members);

        var today = JourneySeeder.ClubToday(DateTimeOffset.UtcNow);
        var sessions = await db.Sessions.OrderBy(s => s.Date).ToListAsync();
        Assert.Equal(2, sessions.Count);
        Assert.All(sessions, s => Assert.Equal(DayOfWeek.Sunday, s.Date.DayOfWeek));
        Assert.True(sessions[0].Date < today);
        Assert.True(sessions[1].Date > today);

        var rsvp = Assert.Single(await db.Rsvps.ToListAsync());
        Assert.Equal((sessions[0].Id, JourneySeeder.MemberClerkUserId, RsvpResponse.Yes), (rsvp.SessionId, rsvp.ClerkUserId, rsvp.Response));
    }

    [Theory]
    [InlineData(JourneySeeder.AdminClerkUserId, "admin", TenantRoles.Admin)]
    [InlineData(JourneySeeder.MemberClerkUserId, "member", TenantRoles.Member)]
    public async Task Each_Token_Gets_Its_Role_In_The_Club(string userId, string clerkRole, string expected)
    {
        await SeedTwiceAsync();
        using var factory = new JourneyFactory(fixture.ConnectionString);

        var response = await ClientFor(factory).SendAsync(ClerkTestTokens.Get(MeEndpoints.Route, Token(userId, clerkRole)));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(expected, (await response.Content.ReadFromJsonAsync<MeResponse>())!.TenantRole);
    }

    [Fact]
    public async Task The_Member_Owes_For_Last_Sunday_Only()
    {
        await SeedTwiceAsync();
        using var factory = new JourneyFactory(fixture.ConnectionString);

        var response = await ClientFor(factory).SendAsync(ClerkTestTokens.Get("/me/dues", Token(JourneySeeder.MemberClerkUserId, "member")));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var dues = (await response.Content.ReadFromJsonAsync<MyDues>())!;
        var owed = Assert.Single(dues.Sessions);
        Assert.Equal(JourneySeeder.PreviousSunday(JourneySeeder.ClubToday(DateTimeOffset.UtcNow)), owed.Date);
        Assert.Equal(JourneySeeder.Venue, owed.Venue);
        Assert.Null(owed.Payment);
        Assert.Equal(Session.DefaultFeeCents, dues.TotalCents);
    }

    [Fact]
    public async Task Recreating_Wipes_The_Journey_Database_And_Applies_Every_Migration()
    {
        // A database of its own on the container, so the shared one is untouched.
        var connectionString = new NpgsqlConnectionStringBuilder(fixture.ConnectionString) { Database = "recreate_journey" }.ConnectionString;
        using var factory = new JourneyFactory(connectionString);

        await RunAsync(factory, seeder => seeder.RecreateDatabaseAsync(CancellationToken.None));
        await RunAsync(factory, seeder => seeder.SeedAsync(CancellationToken.None));
        await RunAsync(factory, seeder => seeder.RecreateDatabaseAsync(CancellationToken.None));

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<EarlyEagles.Infrastructure.Persistence.ApplicationDbContext>();
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
        Assert.False(await db.Tenants.IgnoreQueryFilters().AnyAsync());
        Assert.False(await db.Sessions.IgnoreQueryFilters().AnyAsync());
    }

    [Fact]
    public async Task Recreating_Refuses_The_Shared_Database()
    {
        // The fixture's database is not named for the journey.
        using var factory = new JourneyFactory(fixture.ConnectionString);

        await Assert.ThrowsAsync<InvalidOperationException>(() => RunAsync(factory, seeder => seeder.RecreateDatabaseAsync(CancellationToken.None)));

        await using var db = fixture.CreateContext(PostgresFixture.AlphaTenantId, PostgresFixture.AlphaSlug);
        Assert.True(await db.TenantMembers.AnyAsync());
    }

    private static async Task RunAsync(WebApplicationFactory<Program> factory, Func<JourneySeeder, Task> action)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        await action(scope.ServiceProvider.GetRequiredService<JourneySeeder>());
    }

    private static string Token(string userId, string clerkRole) =>
        ClerkTestTokens.Create(
            userId,
            $"sess_{userId}",
            Issuer,
            Origin,
            JourneyKey,
            extra: ClerkTestTokens.ActiveOrganization(JourneySeeder.ClerkOrganizationId, clerkRole));

    private static HttpClient ClientFor(WebApplicationFactory<Program> factory)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Host = $"{JourneySeeder.TenantSlug}.localhost";
        return client;
    }

    private async Task SeedTwiceAsync()
    {
        // Through the API's registrations, as `--seed-journey` runs it. Twice:
        // the second run must add nothing.
        await SeedLock.WaitAsync();
        try
        {
            using var factory = new JourneyFactory(fixture.ConnectionString);
            for (var run = 0; run < 2; run++)
            {
                await using var scope = factory.Services.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<JourneySeeder>().SeedAsync(CancellationToken.None);
            }
        }
        finally
        {
            SeedLock.Release();
        }
    }

    private sealed class JourneyFactory : WebApplicationFactory<Program>
    {
        private readonly string connectionString;

        public JourneyFactory(string connectionString) => this.connectionString = connectionString;

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(ClerkOptions.TestingEnvironment);
            builder.UseSetting("Clerk:Issuer", Issuer);
            builder.UseSetting("Clerk:AuthorizedParties:0", Origin);
            builder.UseSetting("Clerk:TestSigningKey", ClerkTestTokens.PublicJwk(JourneyKey));
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<NpgsqlDataSource>();
                services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
            });
        }
    }
}
