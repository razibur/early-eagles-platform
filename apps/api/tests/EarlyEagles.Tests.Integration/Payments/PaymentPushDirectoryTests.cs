using EarlyEagles.Domain.Notifications;
using EarlyEagles.Domain.Payments;
using EarlyEagles.Domain.Tenants;
using EarlyEagles.Infrastructure.Notifications;
using EarlyEagles.Infrastructure.Payments;
using EarlyEagles.Infrastructure.Persistence;
using EarlyEagles.Infrastructure.Tenancy;
using EarlyEagles.Tests.Integration.Persistence;
using EarlyEagles.Tests.Integration.Sessions;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace EarlyEagles.Tests.Integration.Payments;

// P1-026.2 — the push consumer has no ambient tenant, so the directory and the
// pruner scope everything themselves: this club's current admins' devices,
// and deletes that can't reach another club.
[Collection(PostgresCollectionDefinition.Name)]
public sealed class PaymentPushDirectoryTests : IAsyncLifetime
{
    private const string Key = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
    private const string Secret = "tBHItJI5svbpez7KI4CCXg";

    private readonly PostgresFixture fixture;
    private readonly string run = Guid.NewGuid().ToString("N")[..8];
    private Guid sessionId;
    private Guid paymentId;
    private PushSubscription adminPhone = null!;
    private PushSubscription adminLaptop = null!;
    private PushSubscription memberPhone = null!;
    private PushSubscription formerAdminPhone = null!;
    private PushSubscription kappaAdminPhone = null!;

    public PaymentPushDirectoryTests(PostgresFixture fixture) => this.fixture = fixture;

    private string Admin => $"user_push_admin_{run}";

    private string Payer => $"user_push_payer_{run}";

    private string FormerAdmin => $"user_push_former_{run}";

    private string KappaAdmin => $"user_push_kappa_{run}";

    public async Task InitializeAsync()
    {
        await SessionApi.SeedClubsAsync(fixture);
        sessionId = await SessionApi.SeedSessionAsync(fixture, feeCents: 1800);

        await using var iota = SessionApi.Iota(fixture);
        iota.TenantMembers.AddRange(
            Member(SessionApi.IotaTenantId, Admin, TenantMemberRole.TenantAdmin, "Admin"),
            Member(SessionApi.IotaTenantId, Payer, TenantMemberRole.Member, "Karim"),
            Member(SessionApi.IotaTenantId, FormerAdmin, TenantMemberRole.Member, "Stepped Down"));

        var created = DateTimeOffset.UtcNow;
        adminPhone = Device(SessionApi.IotaTenantId, Admin, "admin-phone", created);
        adminLaptop = Device(SessionApi.IotaTenantId, Admin, "admin-laptop", created.AddMinutes(1));
        memberPhone = Device(SessionApi.IotaTenantId, Payer, "payer-phone", created);
        formerAdminPhone = Device(SessionApi.IotaTenantId, FormerAdmin, "former-phone", created);
        iota.PushSubscriptions.AddRange(adminLaptop, adminPhone, memberPhone, formerAdminPhone);

        var payment = SessionPayment.Report(Guid.CreateVersion7(), SessionApi.IotaTenantId, sessionId, Payer, 1800, "K Rahman", "ZL1", DateTimeOffset.UtcNow);
        iota.SessionPayments.Add(payment);
        await iota.SaveChangesAsync();
        paymentId = payment.Id;

        await using var kappa = SessionApi.Kappa(fixture);
        kappa.TenantMembers.Add(Member(SessionApi.KappaTenantId, KappaAdmin, TenantMemberRole.TenantAdmin, "Other Club"));
        kappaAdminPhone = Device(SessionApi.KappaTenantId, KappaAdmin, "kappa-phone", created);
        kappa.PushSubscriptions.Add(kappaAdminPhone);
        await kappa.SaveChangesAsync();
    }

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task Finds_The_Facts_And_Every_Device_Of_This_Clubs_Current_Admins_Oldest_First()
    {
        await using var dataSource = NpgsqlDataSource.Create(fixture.ConnectionString);

        var facts = await new EfPaymentPushDirectory(Options(dataSource)).FindAsync(SessionApi.IotaTenantId, paymentId, CancellationToken.None);

        Assert.NotNull(facts);
        Assert.Equal("Karim", facts!.MemberName);
        Assert.Equal("K Rahman", facts.SenderName);

        // Other tests in the class seed their own admins in the same club, so
        // look only at this test's devices.
        var mine = new[] { adminPhone.Id, adminLaptop.Id, memberPhone.Id, formerAdminPhone.Id, kappaAdminPhone.Id };
        var devices = facts.AdminDevices.Where(d => mine.Contains(d.SubscriptionId)).ToList();
        Assert.Equal([adminPhone.Id, adminLaptop.Id], devices.Select(d => d.SubscriptionId));
        var phone = devices[0];
        Assert.Equal((adminPhone.Endpoint, Key, Secret), (phone.Endpoint, phone.P256dh, phone.Auth));
    }

    [Fact]
    public async Task Another_Clubs_Id_Finds_Nothing()
    {
        await using var dataSource = NpgsqlDataSource.Create(fixture.ConnectionString);

        Assert.Null(await new EfPaymentPushDirectory(Options(dataSource)).FindAsync(SessionApi.KappaTenantId, paymentId, CancellationToken.None));
    }

    [Fact]
    public async Task The_Pruner_Deletes_Only_The_Named_Rows_In_That_Club()
    {
        await using var dataSource = NpgsqlDataSource.Create(fixture.ConnectionString);

        // Kappa's id is named under Iota: it must survive.
        await new EfPushSubscriptionPruner(Options(dataSource))
            .RemoveAsync(SessionApi.IotaTenantId, [adminLaptop.Id, kappaAdminPhone.Id], CancellationToken.None);

        await using var db = fixture.CreateContext(new TenantContext());
        var left = await db.PushSubscriptions
            .IgnoreQueryFilters()
            .Where(s => new[] { adminPhone.Id, adminLaptop.Id, memberPhone.Id, kappaAdminPhone.Id }.Contains(s.Id))
            .Select(s => s.Id)
            .ToListAsync();
        Assert.Equal(3, left.Count);
        Assert.DoesNotContain(adminLaptop.Id, left);
        Assert.Contains(kappaAdminPhone.Id, left);
    }

    private static DbContextOptions<ApplicationDbContext> Options(NpgsqlDataSource dataSource) =>
        new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql(dataSource).Options;

    private static TenantMember Member(Guid tenantId, string userId, TenantMemberRole role, string name)
    {
        var member = TenantMember.Create(tenantId, userId, role);
        member.UpdateProfile(name, null, null);
        return member;
    }

    private static PushSubscription Device(Guid tenantId, string userId, string name, DateTimeOffset createdAt) =>
        PushSubscription.Create(Guid.CreateVersion7(), tenantId, userId, $"https://fcm.googleapis.com/fcm/send/{name}-{Guid.NewGuid():N}", Key, Secret, createdAt);
}
