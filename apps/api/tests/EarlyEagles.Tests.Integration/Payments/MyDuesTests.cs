using System.Net;
using System.Net.Http.Json;
using EarlyEagles.Application.Payments;
using EarlyEagles.Domain.Payments;
using EarlyEagles.Domain.Sessions;
using EarlyEagles.Infrastructure.Payments;
using EarlyEagles.Infrastructure.Persistence;
using EarlyEagles.Tests.Integration.Persistence;
using EarlyEagles.Tests.Integration.Sessions;

namespace EarlyEagles.Tests.Integration.Payments;

// P1-032.3 — the rules run against the reader on a pinned clock, each test
// with its own member, in a year no other test uses; the endpoint tests cover
// the route and the total on the real clock with Sundays long past.
[Collection(PostgresCollectionDefinition.Name)]
public sealed class MyDuesTests : IAsyncLifetime
{
    private const string Route = "/me/dues";

    private static readonly DateTime ClubNow = new(2033, 6, 15, 12, 0, 0, DateTimeKind.Unspecified);

    private readonly PostgresFixture fixture;

    public MyDuesTests(PostgresFixture fixture) => this.fixture = fixture;

    public Task InitializeAsync() => SessionApi.SeedClubsAsync(fixture);

    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task A_Played_Sunday_With_Nothing_Reported_Is_Owed_At_The_Fee()
    {
        await using var db = SessionApi.Iota(fixture);
        var session = Played(db, new DateOnly(2033, 3, 6), feeCents: 1800);
        Answer(db, session, "user_dues_plain", RsvpResponse.Yes);
        await db.SaveChangesAsync();

        var due = Assert.Single(await ListAsync("user_dues_plain"));

        Assert.Equal(new DueSession(session.Id, new DateOnly(2033, 3, 6), new TimeOnly(7, 0), "Dues Hall", 1800, null), due);
    }

    [Fact]
    public async Task Reported_Shows_The_Reported_Amount_And_Rejected_The_Fee_With_The_Reason()
    {
        await using var db = SessionApi.Iota(fixture);
        var reported = Played(db, new DateOnly(2033, 3, 13));
        var rejected = Played(db, new DateOnly(2033, 3, 20));
        Answer(db, reported, "user_dues_review", RsvpResponse.Yes);
        Answer(db, rejected, "user_dues_review", RsvpResponse.Yes);
        Pay(db, reported, "user_dues_review", 1200, _ => { });
        Pay(db, rejected, "user_dues_review", 1200, p => p.Reject("user_admin", "No such transfer", DateTimeOffset.UtcNow));
        await db.SaveChangesAsync();

        var dues = await ListAsync("user_dues_review");

        Assert.Equal(2, dues.Count);
        Assert.Equal(1200, dues[0].AmountCents);
        Assert.Equal(new Application.Sessions.MyPayment(PaymentStatus.Reported, 1200, null), dues[0].Payment);
        Assert.Equal(Session.DefaultFeeCents, dues[1].AmountCents);
        Assert.Equal(new Application.Sessions.MyPayment(PaymentStatus.Rejected, 1200, "No such transfer"), dues[1].Payment);
    }

    [Fact]
    public async Task Confirmed_Free_Cancelled_Unstarted_And_Unplayed_Sundays_Owe_Nothing()
    {
        await using var db = SessionApi.Iota(fixture);
        const string user = "user_dues_none";
        var confirmed = Played(db, new DateOnly(2033, 4, 3));
        Answer(db, confirmed, user, RsvpResponse.Yes);
        Pay(db, confirmed, user, Session.DefaultFeeCents, p => p.Confirm("user_admin", DateTimeOffset.UtcNow));
        Answer(db, Played(db, new DateOnly(2033, 4, 10), feeCents: 0), user, RsvpResponse.Yes);
        Answer(db, Played(db, new DateOnly(2033, 4, 17), cancelled: true), user, RsvpResponse.Yes);
        Answer(db, Played(db, new DateOnly(2033, 6, 15), start: new TimeOnly(12, 1)), user, RsvpResponse.Yes);
        Answer(db, Played(db, new DateOnly(2033, 6, 19)), user, RsvpResponse.Yes);
        Answer(db, Played(db, new DateOnly(2033, 4, 24)), user, RsvpResponse.No);
        Answer(db, Played(db, new DateOnly(2033, 5, 1)), user, RsvpResponse.Maybe);
        Played(db, new DateOnly(2033, 5, 8));
        await db.SaveChangesAsync();

        Assert.Empty(await ListAsync(user));
    }

    [Fact]
    public async Task Oldest_First_And_Last_Years_Sundays_Stay()
    {
        await using var db = SessionApi.Iota(fixture);
        const string user = "user_dues_order";
        Answer(db, Played(db, new DateOnly(2033, 2, 6)), user, RsvpResponse.Yes);
        Answer(db, Played(db, new DateOnly(2032, 12, 26)), user, RsvpResponse.Yes);
        Answer(db, Played(db, new DateOnly(2033, 6, 15), start: new TimeOnly(12, 0)), user, RsvpResponse.Yes);
        await db.SaveChangesAsync();

        var dates = (await ListAsync(user)).Select(d => d.Date);

        Assert.Equal([new DateOnly(2032, 12, 26), new DateOnly(2033, 2, 6), new DateOnly(2033, 6, 15)], dates);
    }

    [Fact]
    public async Task Another_Members_And_Another_Clubs_Sundays_Stay_Out()
    {
        await using (var kappa = SessionApi.Kappa(fixture))
        {
            var session = Session.Create(Guid.CreateVersion7(), SessionApi.KappaTenantId, new DateOnly(2033, 1, 9), new TimeOnly(7, 0), "Kappa Hall", Session.DefaultFeeCents, DateTimeOffset.UtcNow);
            kappa.Sessions.Add(session);
            kappa.Rsvps.Add(Rsvp.Create(Guid.CreateVersion7(), SessionApi.KappaTenantId, session.Id, "user_dues_shared", RsvpResponse.Yes, DateTimeOffset.UtcNow));
            await kappa.SaveChangesAsync();
        }

        await using (var iota = SessionApi.Iota(fixture))
        {
            Answer(iota, Played(iota, new DateOnly(2033, 1, 16)), "user_dues_someone_else", RsvpResponse.Yes);
            await iota.SaveChangesAsync();
        }

        Assert.Empty(await ListAsync("user_dues_shared"));
    }

    [Theory]
    [InlineData("Development", "user_dues_route_dev")]
    [InlineData("Production", "user_dues_route_prod")]
    public async Task A_Member_Reads_Their_Dues_With_The_Total(string environment, string user)
    {
        await using (var db = SessionApi.Iota(fixture))
        {
            var first = Played(db, new DateOnly(2020, 3, 1), feeCents: 1500);
            var second = Played(db, new DateOnly(2020, 3, 8), feeCents: 2000);
            Answer(db, first, user, RsvpResponse.Yes);
            Answer(db, second, user, RsvpResponse.Yes);
            Pay(db, second, user, 1800, _ => { });
            await db.SaveChangesAsync();
        }

        using var api = new SessionApi(fixture, environment);

        var dues = await api.Client(userId: user).GetFromJsonAsync<DuesDto>(new Uri(Route, UriKind.Relative));

        Assert.Equal(3300, dues!.TotalCents);
        Assert.Equal(["2020-03-01", "2020-03-08"], dues.Sessions.Select(s => s.Date));
        Assert.Null(dues.Sessions[0].Payment);
        Assert.Equal("Reported", dues.Sessions[1].Payment!.Status);
    }

    [Fact]
    public async Task Nothing_Owed_Is_An_Empty_List_And_Zero()
    {
        using var api = new SessionApi(fixture);

        var dues = await api.Client(userId: "user_dues_nobody").GetFromJsonAsync<DuesDto>(new Uri(Route, UriKind.Relative));

        Assert.Empty(dues!.Sessions);
        Assert.Equal(0, dues.TotalCents);
    }

    [Fact]
    public async Task Without_A_Token_Returns_401()
    {
        using var api = new SessionApi(fixture);

        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Anonymous().GetAsync(new Uri(Route, UriKind.Relative))).StatusCode);
    }

    [Fact]
    public async Task A_Token_From_Another_Club_Returns_403()
    {
        using var api = new SessionApi(fixture);

        var response = await api.Client(organization: SessionApi.KappaOrg).GetAsync(new Uri(Route, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task With_The_Flag_Off_For_The_Club_Returns_404()
    {
        using var api = new SessionApi(fixture, "Production");

        var response = await api.Client(organization: SessionApi.KappaOrg, slug: SessionApi.KappaSlug).GetAsync(new Uri(Route, UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private static Session Played(ApplicationDbContext db, DateOnly date, TimeOnly? start = null, int feeCents = Session.DefaultFeeCents, bool cancelled = false)
    {
        var session = Session.Create(Guid.CreateVersion7(), SessionApi.IotaTenantId, date, start ?? new TimeOnly(7, 0), "Dues Hall", feeCents, DateTimeOffset.UtcNow);
        if (cancelled)
        {
            session.Cancel();
        }

        db.Sessions.Add(session);
        return session;
    }

    private static void Answer(ApplicationDbContext db, Session session, string userId, RsvpResponse response) =>
        db.Rsvps.Add(Rsvp.Create(Guid.CreateVersion7(), SessionApi.IotaTenantId, session.Id, userId, response, DateTimeOffset.UtcNow));

    private static void Pay(ApplicationDbContext db, Session session, string userId, int amountCents, Action<SessionPayment> review)
    {
        var payment = SessionPayment.Report(Guid.CreateVersion7(), SessionApi.IotaTenantId, session.Id, userId, amountCents, "A Rahman", "ZL1", DateTimeOffset.UtcNow);
        review(payment);
        db.SessionPayments.Add(payment);
    }

    private async Task<IReadOnlyList<DueSession>> ListAsync(string userId)
    {
        await using var db = SessionApi.Iota(fixture);
        return await new EfPaymentReader(db).ListDuesAsync(userId, ClubNow, CancellationToken.None);
    }

    private sealed record DuesDto(List<DueDto> Sessions, int TotalCents);

    private sealed record DueDto(Guid SessionId, string Date, string StartTime, string Venue, int AmountCents, PaymentDto? Payment);

    private sealed record PaymentDto(string Status, int AmountCents, string? RejectionReason);
}
