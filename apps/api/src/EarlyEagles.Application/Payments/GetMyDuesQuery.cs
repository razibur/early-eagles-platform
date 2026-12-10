using Mediator;

namespace EarlyEagles.Application.Payments;

/// <summary>
/// The caller's unsettled Sundays in the ambient club (P1-032.3). "Played" is
/// the leaderboard's rule: a yes on a scheduled session that has started.
/// Free sessions, cancelled ones and confirmed payments owe nothing. Not
/// limited to this year: a December Sunday still owed in January stays.
/// </summary>
public sealed record GetMyDuesQuery(string ClerkUserId) : IQuery<MyDues>;
