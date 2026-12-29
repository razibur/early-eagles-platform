using System.Globalization;
using System.Text;

namespace EarlyEagles.Domain.Tenants;

/// <summary>
/// A subdomain to offer a club from its name (P2-010.3): "Café Shuttlers BD!"
/// becomes <c>cafe-shuttlers-bd</c>. Only a suggestion: the owner can change
/// it, and whether it is free is asked separately (P2-010.4). Whatever this
/// returns passes <see cref="Tenant.IsValidSlug"/>.
/// </summary>
public static class SlugSuggestion
{
    /// <summary>Added when the name alone would be reserved, too short or start with a digit.</summary>
    public const string ClubWord = "club";

    // Latin letters that don't decompose into a base letter plus accents.
    private static readonly Dictionary<char, string> Spelled = new()
    {
        ['ß'] = "ss",
        ['æ'] = "ae",
        ['œ'] = "oe",
        ['ø'] = "o",
        ['đ'] = "d",
        ['ð'] = "d",
        ['ł'] = "l",
        ['þ'] = "th",
        ['ı'] = "i",
        ['&'] = "and",
    };

    /// <summary>
    /// The suggested slug for <paramref name="clubName"/>, or <c>null</c> when the
    /// name has no Latin letters or digits to build one from (a name written only
    /// in Bangla, say). Then the owner types their own.
    /// </summary>
    public static string? From(string? clubName)
    {
        if (string.IsNullOrWhiteSpace(clubName))
        {
            return null;
        }

        var words = Words(clubName);
        if (words.Length == 0)
        {
            return null;
        }

        // A slug starts with a letter: "24 Hour Shuttlers" → club-24-hour-shuttlers.
        var slug = char.IsAsciiDigit(words[0]) ? $"{ClubWord}-{words}" : words;
        slug = Fit(slug, Tenant.SlugMaxLength);

        // Too short ("A") or one of the platform's names ("Admin"): add the word.
        if (slug.Length < Tenant.SlugMinLength || ReservedSlugs.Contains(slug))
        {
            slug = $"{Fit(slug, Tenant.SlugMaxLength - ClubWord.Length - 1)}-{ClubWord}";
        }

        return slug;
    }

    /// <summary>
    /// <paramref name="slug"/> with <c>-<paramref name="number"/></c> on the end,
    /// shortened first when needed so it still fits: the next thing to offer when
    /// the slug is taken.
    /// </summary>
    public static string Numbered(string slug, int number)
    {
        ArgumentNullException.ThrowIfNull(slug);
        ArgumentOutOfRangeException.ThrowIfLessThan(number, 2);

        var suffix = "-" + number.ToString(CultureInfo.InvariantCulture);
        return Fit(slug, Tenant.SlugMaxLength - suffix.Length) + suffix;
    }

    // Lowercase ASCII letters and digits, each run of anything else one hyphen,
    // no hyphen at either end.
    private static string Words(string name)
    {
        var builder = new StringBuilder(name.Length);
        var pendingHyphen = false;
        foreach (var c in name.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark)
            {
                // The accent of a letter already written: é → e.
                continue;
            }

            var lower = char.ToLowerInvariant(c);
            var text = char.IsAsciiLetterLower(lower) || char.IsAsciiDigit(lower)
                ? lower.ToString()
                : Spelled.GetValueOrDefault(lower);
            if (text is null)
            {
                // Anything else separates words: spaces, punctuation, other scripts.
                pendingHyphen = builder.Length > 0;
                continue;
            }

            if (pendingHyphen)
            {
                builder.Append('-');
                pendingHyphen = false;
            }

            builder.Append(text);
        }

        return builder.ToString();
    }

    // At most maxLength characters, cut at a word boundary when one is near
    // enough, never ending in a hyphen.
    private static string Fit(string slug, int maxLength)
    {
        if (slug.Length <= maxLength)
        {
            return slug;
        }

        var cut = slug[..maxLength];
        var lastHyphen = cut.LastIndexOf('-');
        if (lastHyphen >= maxLength / 2)
        {
            cut = cut[..lastHyphen];
        }

        return cut.TrimEnd('-');
    }
}
