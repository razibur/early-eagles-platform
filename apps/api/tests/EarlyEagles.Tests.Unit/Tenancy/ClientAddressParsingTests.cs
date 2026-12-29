using System.Net;
using EarlyEagles.Api.Tenancy;
using Microsoft.Extensions.Primitives;

namespace EarlyEagles.Tests.Unit.Tenancy;

// P2-010.6 — the visitor address the API will take from the web app: exactly
// one IPv4 or IPv6 address. Lists, names and junk are refused.
public class ClientAddressParsingTests
{
    [Theory]
    [InlineData("203.0.113.5")]
    [InlineData("2001:db8::1")]
    [InlineData("::1")]
    public void One_Address_Is_Accepted(string value)
    {
        Assert.True(ForwardedTenantHostMiddleware.TryParseClientAddress(new StringValues(value), out var address));
        Assert.Equal(IPAddress.Parse(value), address);
    }

    [Theory]
    [InlineData("")]
    [InlineData("203.0.113.5, 10.0.0.1")]
    [InlineData("203.0.113.5,10.0.0.1")]
    [InlineData("example.com")]
    [InlineData("not an address")]
    [InlineData("1.2.3.4.5")]
    public void Anything_But_One_Address_Is_Refused(string value)
    {
        Assert.False(ForwardedTenantHostMiddleware.TryParseClientAddress(new StringValues(value), out var address));
        Assert.Null(address);
    }

    [Fact]
    public void Two_Header_Values_Or_None_Are_Refused()
    {
        Assert.False(ForwardedTenantHostMiddleware.TryParseClientAddress(new StringValues(["203.0.113.5", "203.0.113.6"]), out _));
        Assert.False(ForwardedTenantHostMiddleware.TryParseClientAddress(StringValues.Empty, out _));
    }

    [Fact]
    public void An_Overlong_Value_Is_Refused_Before_Parsing()
    {
        Assert.False(ForwardedTenantHostMiddleware.TryParseClientAddress(new StringValues(new string('1', 46)), out _));
    }
}
