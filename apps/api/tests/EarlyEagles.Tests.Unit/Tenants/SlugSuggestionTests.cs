using EarlyEagles.Domain.Tenants;

namespace EarlyEagles.Tests.Unit.Tenants;

// P2-010.3 — a subdomain offered from the club's name. Whatever comes out is
// a valid slug, or nothing when the name gives nothing to build one from.
public class SlugSuggestionTests
{
    [Theory]
    [InlineData("Early Eagles", "early-eagles")]
    [InlineData("Café Shuttlers BD!", "cafe-shuttlers-bd")]
    [InlineData("  Smash   &   Drop  ", "smash-and-drop")]
    [InlineData("Straße Badminton", "strasse-badminton")]
    [InlineData("Øresund Shuttle Club", "oresund-shuttle-club")]
    [InlineData("Łódź Birdies", "lodz-birdies")]
    [InlineData("São Paulo — Peteca", "sao-paulo-peteca")]
    [InlineData("Club_42 (Sundays)", "club-42-sundays")]
    [InlineData("eagles.club", "eagles-club")]
    [InlineData("EAGLES", "eagles")]
    public void A_Name_Becomes_Lowercase_Words_Joined_By_Hyphens(string name, string expected)
    {
        Assert.Equal(expected, SlugSuggestion.From(name));
    }

    [Theory]
    [InlineData("24 Hour Shuttlers", "club-24-hour-shuttlers")]
    [InlineData("7", "club-7")]
    public void A_Name_Starting_With_A_Digit_Gets_The_Club_Word_First(string name, string expected)
    {
        Assert.Equal(expected, SlugSuggestion.From(name));
    }

    [Theory]
    [InlineData("Admin", "admin-club")]
    [InlineData("WWW", "www-club")]
    [InlineData("Status!", "status-club")]
    [InlineData("A", "a-club")]
    [InlineData("Ä", "a-club")]
    public void A_Reserved_Or_Too_Short_Name_Gets_The_Club_Word_After(string name, string expected)
    {
        Assert.Equal(expected, SlugSuggestion.From(name));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("!!! ---")]
    [InlineData("ঈগল ক্লাব")] // Bangla only
    [InlineData("羽毛球")]
    public void Nothing_To_Build_From_Gives_No_Suggestion(string? name)
    {
        Assert.Null(SlugSuggestion.From(name));
    }

    [Fact]
    public void Latin_Words_In_A_Mixed_Name_Are_Kept()
    {
        Assert.Equal("eagles-bd", SlugSuggestion.From("ঈগল Eagles ক্লাব BD"));
    }

    [Fact]
    public void A_Long_Name_Is_Cut_At_A_Word_Boundary()
    {
        var name = string.Join(' ', Enumerable.Repeat("shuttlecock", 10)); // 119 characters

        var slug = SlugSuggestion.From(name)!;

        Assert.True(slug.Length <= Tenant.SlugMaxLength);
        Assert.EndsWith("shuttlecock", slug, StringComparison.Ordinal);
        Assert.True(Tenant.IsValidSlug(slug));
    }

    [Fact]
    public void A_Single_Long_Word_Is_Cut_Hard()
    {
        var slug = SlugSuggestion.From(new string('b', 100))!;

        Assert.Equal(new string('b', Tenant.SlugMaxLength), slug);
    }

    [Theory]
    [InlineData("eagles", 2, "eagles-2")]
    [InlineData("eagles", 10, "eagles-10")]
    [InlineData("www-club", 3, "www-club-3")]
    public void A_Taken_Slug_Is_Offered_With_A_Number(string slug, int number, string expected)
    {
        Assert.Equal(expected, SlugSuggestion.Numbered(slug, number));
    }

    [Fact]
    public void A_Numbered_Slug_Still_Fits()
    {
        var longest = new string('a', 30) + "-" + new string('b', 32); // 63

        var numbered = SlugSuggestion.Numbered(longest, 12);

        // Shortened at the word boundary, as long names are, then numbered.
        Assert.Equal(new string('a', 30) + "-12", numbered);
        Assert.True(Tenant.IsValidSlug(numbered));
    }

    [Fact]
    public void A_Numbered_Single_Word_Is_Cut_Hard()
    {
        Assert.Equal(new string('a', 61) + "-7", SlugSuggestion.Numbered(new string('a', 63), 7));
    }

    [Fact]
    public void Numbering_Starts_At_Two()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => SlugSuggestion.Numbered("eagles", 1));
    }

    [Fact]
    public void Every_Suggestion_Is_A_Valid_Slug()
    {
        // Fixed seed: a failure here reproduces. Names mix ASCII, accents,
        // digits, punctuation, other scripts and runs of separators.
        const string alphabet = "abcXYZ019 -_.!&éüßøłÆİ羽ঈগ\t'\"/";
        var random = new Random(20261229);
        for (var i = 0; i < 5000; i++)
        {
            var length = random.Next(0, 90);
            var name = new string(Enumerable.Range(0, length).Select(_ => alphabet[random.Next(alphabet.Length)]).ToArray());

            var slug = SlugSuggestion.From(name);
            if (slug is not null)
            {
                Assert.True(Tenant.IsValidSlug(slug), $"'{name}' gave '{slug}'");
                Assert.True(Tenant.IsValidSlug(SlugSuggestion.Numbered(slug, random.Next(2, 1000))), $"'{slug}' numbered");
            }
        }
    }
}
