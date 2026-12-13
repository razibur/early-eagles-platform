namespace EarlyEagles.Application.Abstractions.Notifications;

/// <summary>
/// What a push says (P1-026), in the shape <c>public/sw.js</c> reads
/// (P0-068.2.1): a JSON <c>{ title, body, url, tag }</c>. <c>Url</c> is a path
/// on the club's site; <c>Tag</c> lets a newer push about the same thing
/// replace the older notification instead of stacking.
/// </summary>
public sealed record PushMessage(string Title, string Body, string Url, string Tag);
