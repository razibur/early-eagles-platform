using EarlyEagles.Domain.Sessions;
using EarlyEagles.Domain.Tenants;
using EarlyEagles.Infrastructure.Identity;
using EarlyEagles.Infrastructure.Persistence;
using EarlyEagles.Infrastructure.Tenancy;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;

namespace EarlyEagles.Infrastructure.Development;

/// <summary>
/// The club the full-stack journey test plays in (P1-029.3): a club linked to
/// a made-up Clerk organization, an admin, a member, last Sunday's session
/// (the member said yes, so it is played and owed) and next Sunday's (no
/// answers yet). The journey signs tokens for these user ids with the
/// organization in their <c>o</c> claim, so the API grants the roles itself.
/// </summary>
/// <remarks>
/// Runs only in the <see cref="ClerkOptions.TestingEnvironment"/> environment.
/// Meant for a fresh database: once the club exists it adds nothing, so a
/// journey that already paid can't be "reset" by seeding again.
/// </remarks>
public sealed class JourneySeeder
{
    public const string TenantSlug = "journey";
    public const string TenantName = "Journey Club";
    public const string ClerkOrganizationId = "org_journey";
    public const string AdminClerkUserId = "user_journey_admin";
    public const string MemberClerkUserId = "user_journey_member";
    public const string Venue = "Journey Hall";

    public static readonly Guid TenantId = new("e0000000-0000-0000-0000-00000000a029");
    public static readonly TimeOnly StartTime = new(7, 0);

    private readonly DbContextOptions<ApplicationDbContext> options;
    private readonly TimeProvider timeProvider;
    private readonly IHostEnvironment environment;

    public JourneySeeder(DbContextOptions<ApplicationDbContext> options, TimeProvider timeProvider, IHostEnvironment environment)
    {
        this.options = options;
        this.timeProvider = timeProvider;
        this.environment = environment;
    }

    /// <summary>The last Sunday before <paramref name="today"/>; on a Sunday, the one a week back.</summary>
    public static DateOnly PreviousSunday(DateOnly today)
    {
        var days = (int)today.DayOfWeek;
        return today.AddDays(-(days == 0 ? 7 : days));
    }

    /// <summary>Today in the club's time zone, which is what the API's dues and week rules use.</summary>
    public static DateOnly ClubToday(DateTimeOffset now)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(Tenant.DefaultTimeZoneId);
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, zone).DateTime);
    }

    /// <summary>True when <paramref name="databaseName"/> names a journey database, the only kind <see cref="RecreateDatabaseAsync"/> drops.</summary>
    public static bool IsJourneyDatabase(string? databaseName) =>
        databaseName is not null && databaseName.Contains(TenantSlug, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Drops the database and builds it again from the migrations, so every
    /// journey run starts from the same rows (P1-029.4). Refused outside
    /// <see cref="ClerkOptions.TestingEnvironment"/>, and for any database
    /// whose name doesn't contain "journey", so a mistyped connection string
    /// can't wipe a developer's club.
    /// </summary>
    public async Task RecreateDatabaseAsync(CancellationToken cancellationToken)
    {
        EnsureTesting();
        var tenantContext = new TenantContext();
        await using var context = new ApplicationDbContext(options, tenantContext);
        var databaseName = context.Database.GetDbConnection().Database;
        if (!IsJourneyDatabase(databaseName))
        {
            throw new InvalidOperationException(
                $"The journey drops only a database whose name contains '{TenantSlug}', not '{databaseName}'.");
        }

        await context.Database.EnsureDeletedAsync(cancellationToken).ConfigureAwait(false);
        await context.Database.MigrateAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task SeedAsync(CancellationToken cancellationToken)
    {
        EnsureTesting();
        var tenantContext = new TenantContext();
        tenantContext.Initialize(TenantId, TenantSlug);
        await using var context = new ApplicationDbContext(options, tenantContext);

        if (await context.Tenants.IgnoreQueryFilters().AnyAsync(t => t.Id == TenantId, cancellationToken).ConfigureAwait(false))
        {
            return;
        }

        var tenant = Tenant.Create(TenantId, TenantSlug, TenantName);
        tenant.LinkClerkOrganization(ClerkOrganizationId);
        context.Tenants.Add(tenant);
        await context.SaveChangesAsync(cancellationToken).ConfigureAwait(false);

        var admin = TenantMember.Create(TenantId, AdminClerkUserId, TenantMemberRole.TenantAdmin);
        admin.UpdateProfile("Journey Admin", "journey-admin@example.com", null);
        var member = TenantMember.Create(TenantId, MemberClerkUserId, TenantMemberRole.Member);
        member.UpdateProfile("Journey Member", "journey-member@example.com", null);
        context.TenantMembers.AddRange(admin, member);

        var now = timeProvider.GetUtcNow();
        var today = ClubToday(now);
        var played = Session.Create(Guid.CreateVersion7(), TenantId, PreviousSunday(today), StartTime, Venue, Session.DefaultFeeCents, now);
        var upcoming = Session.Create(Guid.CreateVersion7(), TenantId, DevelopmentSeeder.NextSunday(today), StartTime, Venue, Session.DefaultFeeCents, now);
        context.Sessions.AddRange(played, upcoming);
        context.Rsvps.Add(Rsvp.Create(Guid.CreateVersion7(), TenantId, played.Id, MemberClerkUserId, RsvpResponse.Yes, now));

        await context.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }

    private void EnsureTesting()
    {
        if (!environment.IsEnvironment(ClerkOptions.TestingEnvironment))
        {
            throw new InvalidOperationException(
                $"The journey seed runs in the '{ClerkOptions.TestingEnvironment}' environment only, not '{environment.EnvironmentName}'.");
        }
    }
}
