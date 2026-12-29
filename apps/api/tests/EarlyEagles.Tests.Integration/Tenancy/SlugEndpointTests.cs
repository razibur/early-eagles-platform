using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EarlyEagles.Api.Tenancy;
using EarlyEagles.Application.Tenants;
using EarlyEagles.Tests.Integration.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;

namespace EarlyEagles.Tests.Integration.Tenancy;

// P2-010.4 — GET /slugs/{slug} through the real pipeline and Postgres:
// anonymous, on the bare host, in Production too (sign-up asks before any
// club exists), and "taken" counts every club row. The fixture's clubs are
// alpha and beta.
[Collection(PostgresCollectionDefinition.Name)]
public sealed class SlugEndpointTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly PostgresFixture fixture;

    public SlugEndpointTests(PostgresFixture fixture) => this.fixture = fixture;

    [Theory]
    [InlineData("free-slugcheck-name", SlugStatus.Free, null)]
    [InlineData(PostgresFixture.AlphaSlug, SlugStatus.Taken, "alpha-2")]
    [InlineData("admin", SlugStatus.Reserved, "admin-club")]
    [InlineData("Shuttle_Kings_Slugcheck", SlugStatus.Invalid, "shuttle-kings-slugcheck")] // a name no other test uses: the database is shared
    public async Task Each_Answer_Comes_From_The_Clubs_In_The_Database(string slug, SlugStatus status, string? suggestion)
    {
        using var factory = new SlugFactory(fixture.ConnectionString, "Development");

        var answer = await CheckAsync(factory, slug);

        Assert.Equal(new SlugCheckResponse(slug, status, suggestion), answer);
    }

    [Fact]
    public async Task A_Club_Name_Can_Be_Asked_Url_Encoded()
    {
        using var factory = new SlugFactory(fixture.ConnectionString, "Development");

        var answer = await CheckAsync(factory, "Beta Badminton & Co!");

        Assert.Equal(new SlugCheckResponse("Beta Badminton & Co!", SlugStatus.Invalid, "beta-badminton-and-co"), answer);
    }

    [Fact]
    public async Task In_Production_It_Answers_On_The_Bare_Host_Without_A_Token()
    {
        using var factory = new SlugFactory(fixture.ConnectionString, "Production");

        var answer = await CheckAsync(factory, PostgresFixture.BetaSlug);

        // Not the tenant gate's 400 "Tenant not specified", not a 401.
        Assert.Equal(new SlugCheckResponse(PostgresFixture.BetaSlug, SlugStatus.Taken, "beta-2"), answer);
    }

    [Fact]
    public async Task The_Status_Is_Sent_As_A_Word()
    {
        using var factory = new SlugFactory(fixture.ConnectionString, "Development");
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Host = "localhost";

        var body = await client.GetStringAsync(new Uri($"{SlugEndpoints.Route}/{PostgresFixture.AlphaSlug}", UriKind.Relative));

        Assert.Contains("\"status\":\"Taken\"", body, StringComparison.Ordinal);
    }

    private static async Task<SlugCheckResponse> CheckAsync(WebApplicationFactory<Program> factory, string slug)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Host = "localhost";

        var response = await client.GetAsync(new Uri($"{SlugEndpoints.Route}/{Uri.EscapeDataString(slug)}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SlugCheckResponse>(Json))!;
    }

    private sealed class SlugFactory : WebApplicationFactory<Program>
    {
        private readonly string connectionString;
        private readonly string environment;

        public SlugFactory(string connectionString, string environment)
        {
            this.connectionString = connectionString;
            this.environment = environment;
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(environment);
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<NpgsqlDataSource>();
                services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
            });
        }
    }
}
