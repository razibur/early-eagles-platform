using EarlyEagles.Application.Abstractions.Tenancy;
using EarlyEagles.Application.Tenants;

namespace EarlyEagles.Tests.Unit.Tenants;

// P2-010.4 — free, invalid, reserved or taken, and when it isn't free a free
// slug to offer, found in one directory query.
public class CheckSlugQueryHandlerTests
{
    [Fact]
    public async Task A_Valid_Slug_No_Club_Holds_Is_Free()
    {
        var (check, directory) = await CheckAsync("eagles");

        Assert.Equal(new SlugCheck(SlugStatus.Free, null), check);
        Assert.Equal(1, directory.Queries);
    }

    [Fact]
    public async Task A_Taken_Slug_Offers_The_First_Free_Number()
    {
        var (check, directory) = await CheckAsync("eagles", "eagles", "eagles-2", "eagles-3");

        Assert.Equal(new SlugCheck(SlugStatus.Taken, "eagles-4"), check);
        Assert.Equal(2, directory.Queries);
    }

    [Fact]
    public async Task When_Every_Number_Is_Taken_There_Is_No_Suggestion()
    {
        var taken = Enumerable.Range(2, CheckSlugQueryHandler.HighestNumber - 1).Select(n => $"eagles-{n}").Prepend("eagles").ToArray();

        var (check, _) = await CheckAsync("eagles", taken);

        Assert.Equal(new SlugCheck(SlugStatus.Taken, null), check);
    }

    [Theory]
    [InlineData("admin", "admin-club")]
    [InlineData("www", "www-club")]
    public async Task A_Reserved_Name_Offers_It_With_The_Club_Word(string input, string expected)
    {
        var (check, directory) = await CheckAsync(input);

        Assert.Equal(new SlugCheck(SlugStatus.Reserved, expected), check);
        Assert.Equal(1, directory.Queries);
    }

    [Fact]
    public async Task A_Reserved_Suggestion_That_Is_Taken_Is_Numbered()
    {
        var (check, _) = await CheckAsync("admin", "admin-club");

        Assert.Equal(new SlugCheck(SlugStatus.Reserved, "admin-club-2"), check);
    }

    [Theory]
    [InlineData("Café Shuttlers BD!", "cafe-shuttlers-bd")]
    [InlineData("Early_Eagles", "early-eagles")]
    [InlineData("-bad-start", "bad-start")]
    [InlineData("a", "a-club")]
    public async Task Anything_Else_Is_Invalid_And_Offers_A_Slug_Built_From_It(string input, string expected)
    {
        var (check, _) = await CheckAsync(input);

        Assert.Equal(new SlugCheck(SlugStatus.Invalid, expected), check);
    }

    [Fact]
    public async Task A_Name_Whose_Slug_Is_Taken_Offers_The_Next_Number()
    {
        var (check, _) = await CheckAsync("Early Eagles", "early-eagles");

        Assert.Equal(new SlugCheck(SlugStatus.Invalid, "early-eagles-2"), check);
    }

    [Theory]
    [InlineData("ঈগল ক্লাব")]
    [InlineData("!!!")]
    public async Task Nothing_To_Build_From_Is_Invalid_With_No_Suggestion_And_No_Query(string input)
    {
        var (check, directory) = await CheckAsync(input);

        Assert.Equal(new SlugCheck(SlugStatus.Invalid, null), check);
        Assert.Equal(0, directory.Queries);
    }

    [Fact]
    public async Task A_Very_Long_Input_Is_Only_Read_So_Far()
    {
        var input = string.Concat(Enumerable.Repeat("smash ", 1000));

        var (check, directory) = await CheckAsync(input);

        Assert.Equal(SlugStatus.Invalid, check.Status);
        Assert.NotNull(check.Suggestion);
        Assert.True(EarlyEagles.Domain.Tenants.Tenant.IsValidSlug(check.Suggestion));
        Assert.All(directory.Asked, slug => Assert.True(slug.Length <= EarlyEagles.Domain.Tenants.Tenant.SlugMaxLength));
    }

    private static async Task<(SlugCheck Check, FakeSlugDirectory Directory)> CheckAsync(string input, params string[] taken)
    {
        var directory = new FakeSlugDirectory(taken);
        var check = await new CheckSlugQueryHandler(directory).Handle(new CheckSlugQuery(input), CancellationToken.None);
        return (check, directory);
    }

    private sealed class FakeSlugDirectory(IEnumerable<string> taken) : ISlugDirectory
    {
        private readonly HashSet<string> taken = new(taken, StringComparer.Ordinal);

        public int Queries { get; private set; }

        public List<string> Asked { get; } = [];

        public Task<IReadOnlySet<string>> TakenAsync(IReadOnlyCollection<string> slugs, CancellationToken cancellationToken)
        {
            Queries++;
            Asked.AddRange(slugs);
            IReadOnlySet<string> result = slugs.Where(taken.Contains).ToHashSet(StringComparer.Ordinal);
            return Task.FromResult(result);
        }
    }
}
