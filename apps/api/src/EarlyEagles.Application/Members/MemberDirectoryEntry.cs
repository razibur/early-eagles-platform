using System.Text.Json.Serialization;
using EarlyEagles.Domain.Tenants;

namespace EarlyEagles.Application.Members;

/// <summary>
/// One current member of the club as any other member may see them (P1-018.1):
/// name, avatar and role. <c>DisplayName</c> and <c>ImageUrl</c> are <c>null</c>
/// when Clerk has none. Email stays out: members don't see each other's contact details.
/// </summary>
public sealed record MemberDirectoryEntry(
    string ClerkUserId,
    string? DisplayName,
    string? ImageUrl,
    [property: JsonConverter(typeof(JsonStringEnumConverter<TenantMemberRole>))] TenantMemberRole Role);
