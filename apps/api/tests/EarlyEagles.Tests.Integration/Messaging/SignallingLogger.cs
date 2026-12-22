using Microsoft.Extensions.Logging;

namespace EarlyEagles.Tests.Integration.Messaging;

/// <summary>
/// A logger a test can wait on: <see cref="WaitFor"/> completes when a line
/// containing the needle is written (or already was). A handshake with a
/// hosted handler, instead of a sleep.
/// </summary>
internal sealed class SignallingLogger<T> : ILogger<T>
{
    private readonly List<string> lines = [];
    private readonly List<(string Needle, TaskCompletionSource<string> Signal)> waiters = [];

    public Task<string> WaitFor(string needle)
    {
        var signal = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (lines)
        {
            var existing = lines.Find(l => l.Contains(needle, StringComparison.Ordinal));
            if (existing is not null)
            {
                return Task.FromResult(existing);
            }

            waiters.Add((needle, signal));
        }

        return signal.Task;
    }

    public IDisposable? BeginScope<TState>(TState state)
        where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => true;

    public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
    {
        ArgumentNullException.ThrowIfNull(formatter);
        var line = formatter(state, exception);
        lock (lines)
        {
            lines.Add(line);
            foreach (var waiter in waiters.Where(w => line.Contains(w.Needle, StringComparison.Ordinal)).ToList())
            {
                waiters.Remove(waiter);
                waiter.Signal.TrySetResult(line);
            }
        }
    }
}
