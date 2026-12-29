using EarlyEagles.Api.Announcements;
using EarlyEagles.Api.Auditing;
using EarlyEagles.Api.Authentication;
using EarlyEagles.Api.ExceptionHandling;
using EarlyEagles.Api.Health;
using EarlyEagles.Api.Members;
using EarlyEagles.Api.Notifications;
using EarlyEagles.Api.Observability;
using EarlyEagles.Api.OpenApi;
using EarlyEagles.Api.Payments;
using EarlyEagles.Api.RateLimiting;
using EarlyEagles.Api.Sessions;
using EarlyEagles.Api.Tenancy;
using EarlyEagles.Api.Webhooks;
using EarlyEagles.Application;
using EarlyEagles.Infrastructure;
using EarlyEagles.Infrastructure.Development;
using EarlyEagles.Infrastructure.Messaging;
using EarlyEagles.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.AddTelemetry();

builder.Services.AddOpenApi(options =>
{
    options.AddDocumentTransformer<BearerSecuritySchemeTransformer>();
    options.AddDocumentTransformer<TenantResolutionTransformer>();
    options.AddOperationTransformer<TenantHeaderOperationTransformer>();
    options.AddOperationTransformer<BearerSecurityRequirementOperationTransformer>();
});

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddExceptionHandling();
builder.Services.AddClerkAuthentication();
builder.Services.AddTransient<TenantResolutionMiddleware>();

// The web app's /api/* forwarding (P0-071.4, ADR-0016): optional, but a key
// that is set must be long enough, or the API refuses to start.
builder.Services.AddOptions<TrustedProxyOptions>()
    .Bind(builder.Configuration.GetSection(TrustedProxyOptions.SectionName))
    .Validate(
        options => string.IsNullOrEmpty(options.Key) || TrustedProxyOptions.IsValidKey(options.Key),
        $"{TrustedProxyOptions.SectionName}:{nameof(TrustedProxyOptions.Key)} must be at least {TrustedProxyOptions.MinimumKeyLength} characters with no whitespace.")
    .ValidateOnStart();
builder.Services.AddTransient<ForwardedTenantHostMiddleware>();

// Per-visitor limits on the anonymous endpoints (P2-010.6).
builder.Services.AddEarlyEaglesRateLimiting(builder.Configuration);
builder.Services.AddTransient<TelemetryEnrichmentMiddleware>();
builder.Services.AddScoped<ClerkWebhookDispatcher>();
builder.Services.AddScoped<StripeWebhookDispatcher>();

// Readiness checks behind /ready (P0-026.2). Each has its own timeout so one
// slow dependency fails the probe quickly instead of hanging it. The bus is
// checked only where one is configured; without it the outbox just logs.
var healthChecks = builder.Services.AddHealthChecks()
    .AddCheck<PostgresHealthCheck>(PostgresHealthCheck.Name, timeout: TimeSpan.FromSeconds(5));
if (EarlyEagles.Infrastructure.DependencyInjection.IsMessageBusConfigured(builder.Configuration))
{
    healthChecks.AddCheck<ServiceBusHealthCheck>(ServiceBusHealthCheck.Name, timeout: TimeSpan.FromSeconds(5));
}

var app = builder.Build();

// `dotnet run -- --seed` fills a local database and exits (P1-004.1). Refused
// anywhere but Development, so sample people can't reach a real club.
if (args.Contains("--seed"))
{
    if (!app.Environment.IsDevelopment())
    {
        throw new InvalidOperationException("--seed runs in Development only.");
    }

    await using var seedScope = app.Services.CreateAsyncScope();
    await seedScope.ServiceProvider.GetRequiredService<DevelopmentSeeder>().SeedAsync(CancellationToken.None);
    return;
}

// `dotnet run -- --seed-journey` rebuilds the journey database from the
// migrations (P1-029.4) and fills it with the club the full-stack journey test
// plays in (P1-029.3), then exits. The seeder itself refuses any environment
// but Testing, and any database whose name lacks "journey".
if (args.Contains("--seed-journey"))
{
    await using var journeyScope = app.Services.CreateAsyncScope();
    var journeySeeder = journeyScope.ServiceProvider.GetRequiredService<JourneySeeder>();
    await journeySeeder.RecreateDatabaseAsync(CancellationToken.None);
    await journeySeeder.SeedAsync(CancellationToken.None);
    return;
}

// UseExceptionHandler is registered first so it can catch exceptions from any
// later middleware. With no path argument it picks up the IExceptionHandler
// instances registered via AddExceptionHandler<T>.
app.UseExceptionHandler();

// /openapi/v1.json (Microsoft.AspNetCore.OpenApi) and /swagger UI are gated on
// non-production. Swashbuckle.AspNetCore.SwaggerUI consumes the doc Microsoft
// generates — we don't pull in Swashbuckle's own generator. Production traffic
// must never see the API surface listed; tenant docs ship out-of-band.
if (!app.Environment.IsProduction())
{
    app.MapOpenApi();
    app.UseSwaggerUI(options =>
    {
        options.SwaggerEndpoint("/openapi/v1.json", "EarlyEagles API v1");
        options.RoutePrefix = "swagger";
        options.DocumentTitle = "EarlyEagles API — " + app.Environment.EnvironmentName;
    });
}

app.UseHttpsRedirection();

// Tenant resolution runs before any handler so downstream code (EF query
// filter in P0-032.2, Mediator behaviors, feature endpoints) can rely on
// ITenantContext having been populated for subdomain-bearing requests. In
// Production a missing subdomain -> 400 and an unknown slug -> 404 (P0-031.3);
// outside Production misses pass through unresolved for dev-host convenience.
// A request forwarded by the web app carries the club's address in
// X-Forwarded-Host, believed only with the shared proxy key (ADR-0016).
app.UseMiddleware<ForwardedTenantHostMiddleware>();
app.UseMiddleware<TenantResolutionMiddleware>();

// Clerk session tokens (P0-035.2). Before telemetry enrichment, which tags
// the span and log scope with the user's id.
app.UseAuthentication();
app.UseAuthorization();

// After the forwarded-request middleware, which sets the visitor's address the
// limiter partitions by (P2-010.6).
app.UseRateLimiter();

// Tag the request's trace span with tenant and user ids (P0-089.2).
app.UseMiddleware<TelemetryEnrichmentMiddleware>();

app.MapHealthEndpoints();
app.MapTenancyEndpoints();

// Sign-up's "is this subdomain free?" (P2-010.4); anonymous, no club needed.
app.MapSlugEndpoints();
app.MapTenantMembersEndpoints();
app.MapMeEndpoints();

// Clerk webhook receiver (P0-036.1); anonymous, authenticated by its Svix
// signature (P0-037).
app.MapClerkWebhookEndpoints();

// Stripe webhook receiver (P0-043.1); anonymous, authenticated by its
// Stripe-Signature (P0-044).
app.MapStripeWebhookEndpoints();

// Audit log query (P0-048.1), tenant admins only (P0-048.2).
app.MapAuditEventsEndpoints();

// Web Push subscriptions (P0-068.3.2), members of the request's tenant only.
app.MapPushEndpoints();

// Sunday sessions (P1-006), behind the sessions feature flag.
app.MapSessionEndpoints();
app.MapPaymentEndpoints();
app.MapAnnouncementEndpoints();
app.MapMemberEndpoints();

app.Run();

public partial class Program
{
}
