using System.Text.Json.Serialization;
using EarlyEagles.Application.Tenants;

namespace EarlyEagles.Api.Tenancy;

/// <summary>The answer to <c>GET /slugs/{slug}</c>: the slug asked about, its status (as a word, like the API's other enums), and a free one to offer.</summary>
public sealed record SlugCheckResponse(
    string Slug,
    [property: JsonConverter(typeof(JsonStringEnumConverter<SlugStatus>))] SlugStatus Status,
    string? Suggestion);
