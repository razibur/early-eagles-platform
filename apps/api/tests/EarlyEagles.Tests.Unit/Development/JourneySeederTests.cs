using EarlyEagles.Infrastructure.Development;
using EarlyEagles.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace EarlyEagles.Tests.Unit.Development;

// P1-029.3 — the journey seed refuses every environment but Testing before it
// touches a database, and "last Sunday" is always a Sunday before today.
// P1-029.4 — dropping the database is refused the same way, and for any
// database whose name doesn't say it's the journey's.
public class JourneySeederTests
{
    [Theory]
    [InlineData("Production")]
    [InlineData("Staging")]
    [InlineData("Development")]
    public async Task It_Refuses_Any_Environment_But_Testing(string environment)
    {
        // A database that doesn't exist: the refusal must come before any query.
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql("Host=invalid.invalid;Database=none").Options;
        var seeder = new JourneySeeder(options, TimeProvider.System, new FakeEnvironment(environment));

        var exception = await Assert.ThrowsAsync<InvalidOperationException>(() => seeder.SeedAsync(CancellationToken.None));

        Assert.Contains("'Testing'", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Production")]
    [InlineData("Staging")]
    [InlineData("Development")]
    public async Task Recreating_The_Database_Is_Refused_Outside_Testing(string environment)
    {
        // Named like a journey database, so only the environment can stop it.
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql("Host=invalid.invalid;Database=earlyeagles_journey").Options;
        var seeder = new JourneySeeder(options, TimeProvider.System, new FakeEnvironment(environment));

        var exception = await Assert.ThrowsAsync<InvalidOperationException>(() => seeder.RecreateDatabaseAsync(CancellationToken.None));

        Assert.Contains("'Testing'", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("earlyeagles")]
    [InlineData("postgres")]
    [InlineData("club_prod")]
    public async Task Recreating_Refuses_A_Database_Not_Named_For_The_Journey(string database)
    {
        // Host invalid: the refusal must come before any connection.
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseNpgsql($"Host=invalid.invalid;Database={database}").Options;
        var seeder = new JourneySeeder(options, TimeProvider.System, new FakeEnvironment("Testing"));

        var exception = await Assert.ThrowsAsync<InvalidOperationException>(() => seeder.RecreateDatabaseAsync(CancellationToken.None));

        Assert.Contains($"'{database}'", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("earlyeagles_journey", true)]
    [InlineData("Journey", true)]
    [InlineData("earlyeagles", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void Only_A_Database_Named_For_The_Journey_Counts(string? database, bool expected)
    {
        Assert.Equal(expected, JourneySeeder.IsJourneyDatabase(database));
    }

    [Theory]
    [InlineData("2026-12-27", "2026-12-20")] // Sunday → the Sunday before
    [InlineData("2026-12-28", "2026-12-27")] // Monday
    [InlineData("2027-01-02", "2026-12-27")] // Saturday
    public void Previous_Sunday_Is_Strictly_Before_Today(string today, string expected)
    {
        Assert.Equal(DateOnly.Parse(expected, System.Globalization.CultureInfo.InvariantCulture), JourneySeeder.PreviousSunday(DateOnly.Parse(today, System.Globalization.CultureInfo.InvariantCulture)));
    }

    [Fact]
    public void Club_Today_Is_In_The_Club_Time_Zone()
    {
        // 03:00 UTC on Monday is still Sunday evening in New York.
        Assert.Equal(new DateOnly(2026, 12, 27), JourneySeeder.ClubToday(new DateTimeOffset(2026, 12, 28, 3, 0, 0, TimeSpan.Zero)));
    }

    private sealed class FakeEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;

        public string ApplicationName { get; set; } = "EarlyEagles.Api";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
