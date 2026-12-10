// The masthead's edition line (P1-032.5): today on the device's clock, "Wed,
// Dec 9", and "Match Day · Sun, Dec 13" on a Sunday, the club's day. Month
// first, in words, so no one reads 09.12 as September.

export function formatEdition(now: Date): string {
  const day = now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  return now.getDay() === 0 ? `Match Day · ${day}` : day
}

/** "2026-12-09", the local calendar date, for a <time dateTime>. */
export function isoDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
