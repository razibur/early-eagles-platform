import { expect, test } from "@playwright/test"

import { answerLine, formatLongDate, mondayOf, shiftWeek, sundayOf, weekCaption, weeksAgo, weekToShow } from "../lib/sessions/week"

// P1-015.1 — the week navigator's arithmetic. Pure; run once.
test.describe("week helpers", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "pure function; run once")
  })

  const day = (d: Date | null) => d && [d.getFullYear(), d.getMonth() + 1, d.getDate()]

  test("a week runs Monday to the Sunday that ends it", () => {
    expect(day(mondayOf("2026-W48"))).toEqual([2026, 11, 23])
    expect(day(sundayOf("2026-W48"))).toEqual([2026, 11, 29])
    // Week 1 can start in the year before: 2026-W01 begins Monday 29 December 2025.
    expect(day(mondayOf("2026-W01"))).toEqual([2025, 12, 29])
    // 2026 has 53 weeks; 2025 doesn't.
    expect(day(sundayOf("2026-W53"))).toEqual([2027, 1, 3])
    expect(mondayOf("2025-W53")).toBeNull()
  })

  test("anything that isn't an ISO week is refused", () => {
    for (const bad of ["", "2026-48", "2026-W00", "2026-W54", "2026-W4", "26-W48", "2026-W48x", "<script>"]) expect(mondayOf(bad), bad).toBeNull()
    expect(() => shiftWeek("nope", 1)).toThrow()
  })

  test("shifting crosses year ends, both ways", () => {
    expect(shiftWeek("2026-W48", -1)).toBe("2026-W47")
    expect(shiftWeek("2026-W48", 1)).toBe("2026-W49")
    expect(shiftWeek("2026-W01", -1)).toBe("2025-W52")
    expect(shiftWeek("2026-W53", 1)).toBe("2027-W01")
    expect(shiftWeek("2026-W10", -52)).toBe("2025-W10")
  })

  test("weeks ago counts whole weeks, across daylight saving", () => {
    const sunday = new Date(2026, 10, 29, 23, 59) // the last minute of 2026-W48
    expect(weeksAgo("2026-W48", sunday)).toBe(0)
    expect(weeksAgo("2026-W47", sunday)).toBe(1)
    expect(weeksAgo("2026-W49", sunday)).toBe(-1)
    // US clocks went back on 1 November 2026 (W44); 2026-W40 is in summer time.
    expect(weeksAgo("2026-W40", sunday)).toBe(8)
    expect(weeksAgo("2025-W48", sunday)).toBe(52)
    // Clocks went forward on 8 March 2026 (W10), so that span is an hour short of four weeks.
    expect(weeksAgo("2026-W10", new Date(2026, 3, 1))).toBe(4)
  })

  test("the week to show: a past or current week as asked, anything else this week", () => {
    const now = new Date(2026, 10, 25, 10, 0) // Wednesday of 2026-W48
    expect(weekToShow("2026-W30", now)).toBe("2026-W30")
    expect(weekToShow("2026-W48", now)).toBe("2026-W48")
    expect(weekToShow("2026-W49", now)).toBe("2026-W48") // no peeking ahead
    expect(weekToShow("garbage", now)).toBe("2026-W48")
    expect(weekToShow(null, now)).toBe("2026-W48")
  })

  test("captions say how far back", () => {
    const now = new Date(2026, 10, 25)
    expect(weekCaption("2026-W48", now)).toBe("This week")
    expect(weekCaption("2026-W47", now)).toBe("Last week")
    expect(weekCaption("2026-W45", now)).toBe("3 weeks ago")
  })

  test("the long date reads like the club writes it", () => {
    expect(formatLongDate(new Date(2025, 0, 1))).toBe("Wednesday, January 1, 2025")
    expect(formatLongDate(sundayOf("2026-W48")!)).toBe("Sunday, November 29, 2026")
  })

  test("your answer reads in the past once the Sunday has started", () => {
    expect(answerLine("Yes", true)).toBe("You played")
    expect(answerLine("No", true)).toBe("You were out")
    expect(answerLine("Maybe", true)).toBe("You said maybe")
    expect(answerLine(null, true)).toBe("No answer")
    expect(answerLine("Yes", false)).toBe("You're in")
    expect(answerLine("No", false)).toBe("You're out")
    expect(answerLine("Maybe", false)).toBe("You're a maybe")
    expect(answerLine(null, false)).toBe("No answer yet")
  })
})
