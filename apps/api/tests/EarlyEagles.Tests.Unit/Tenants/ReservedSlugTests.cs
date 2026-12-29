using EarlyEagles.Domain.Tenants;

namespace EarlyEagles.Tests.Unit.Tenants;

// P2-010.1 — no club can take one of the platform's own subdomains. The
// format rules still come first; reserved names are refused on top of them.
public class ReservedSlugTests
{
    [Theory]
    [InlineData("www")]
    [InlineData("api")]
    [InlineData("admin")]
    [InlineData("login")]
    [InlineData("status")]
    [InlineData("sign-in")]
    [InlineData("earlyeagles")]
    public void A_Reserved_Name_Is_Not_A_Valid_Slug(string slug)
    {
        Assert.False(Tenant.IsValidSlug(slug));

        var exception = Assert.Throws<ArgumentException>(() => Tenant.Create(Guid.NewGuid(), slug, "Club"));
        Assert.Contains("reserved", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("early-eagles")] // Tenant 0
    [InlineData("journey")]
    [InlineData("alpha")]
    [InlineData("beta")]
    [InlineData("www-badminton")] // contains a reserved word, isn't one
    [InlineData("admins-club")]
    [InlineData("api2")]
    public void Names_That_Only_Look_Like_One_Are_Fine(string slug)
    {
        Assert.True(Tenant.IsValidSlug(slug));
        Assert.Equal(slug, Tenant.Create(Guid.NewGuid(), slug, "Club").Slug);
    }

    [Fact]
    public void Every_Reserved_Name_Would_Otherwise_Be_A_Valid_Slug()
    {
        // A reserved name the format rules already refuse is dead weight, and a
        // typo there (an uppercase letter, a space) would reserve nothing.
        Assert.All(ReservedSlugs.All, slug =>
        {
            Assert.True(ReservedSlugs.Contains(slug));
            Assert.Matches("^[a-z][a-z0-9-]*[a-z0-9]$", slug);
            Assert.DoesNotContain("--", slug, StringComparison.Ordinal);
            Assert.InRange(slug.Length, Tenant.SlugMinLength, Tenant.SlugMaxLength);
        });
    }

    [Fact]
    public void The_List_Is_Sorted_Without_Duplicates()
    {
        Assert.Equal(ReservedSlugs.All.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal), ReservedSlugs.All);
    }

    [Theory]
    [InlineData("WWW")]
    [InlineData(" www")]
    [InlineData(null)]
    public void Only_The_Exact_Lowercase_Name_Matches(string? slug)
    {
        // Slugs are lowercase by the format rules, which refuse these anyway.
        Assert.False(ReservedSlugs.Contains(slug));
    }
}
