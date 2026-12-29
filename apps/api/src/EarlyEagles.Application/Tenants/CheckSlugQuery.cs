using Mediator;

namespace EarlyEagles.Application.Tenants;

/// <summary>
/// Can a new club have <paramref name="Input"/> as its subdomain (P2-010.4)?
/// Anything may be asked, a club's name included: when the input isn't free
/// the result offers a free slug built from it, so "Café Shuttlers BD!" comes
/// back <see cref="SlugStatus.Invalid"/> with <c>cafe-shuttlers-bd</c> offered.
/// </summary>
public sealed record CheckSlugQuery(string Input) : IQuery<SlugCheck>;
