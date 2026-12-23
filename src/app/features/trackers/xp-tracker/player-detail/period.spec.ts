import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_HISTORY, dayLabel, dayRange, offeredPeriod, periodsFor } from './period';

describe('periodsFor', () => {
  it.each([
    [0, [7, 30, 60, 90]],
    [97, [7, 30, 60, 90]],
    [98, [7, 30, 90, 180]],
    [187, [7, 30, 90, 180]],
    [188, [7, 30, 90, 180, 365]],
    [372, [7, 30, 90, 180, 365]],
    [373, [7, 30, 90, 180, 365, ALL_HISTORY]],
  ])('offers a longer period a week after the history passes the one before it (%i days)', (days, periods) => {
    expect(periodsFor(days)).toEqual(periods);
  });
});

describe('offeredPeriod', () => {
  it('keeps the picked period, or takes the next one that covers it, or the longest', () => {
    expect(offeredPeriod(180, periodsFor(130))).toBe(180);
    expect(offeredPeriod(60, periodsFor(130))).toBe(90);
    expect(offeredPeriod(ALL_HISTORY, periodsFor(250))).toBe(365);
    expect(offeredPeriod(365, periodsFor(40))).toBe(90);
  });
});

describe('dayLabel', () => {
  afterEach(() => vi.useRealTimers());

  it("adds the year only when it isn't this year", () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 2, 12), toFake: ['Date'] });
    expect(dayLabel(new Date(2027, 0, 1))).toBe('1 Jan');
    expect(dayLabel(new Date(2026, 11, 31))).toBe('31 Dec 2026');
  });

  it('gives a range the year once when both days are in it', () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 9, 12), toFake: ['Date'] });
    expect(dayRange(new Date(2027, 0, 1), new Date(2027, 0, 8))).toEqual(['1 Jan', '8 Jan']);
    expect(dayRange(new Date(2026, 11, 28), new Date(2027, 0, 4))).toEqual(['28 Dec 2026', '4 Jan']);
    expect(dayRange(new Date(2026, 11, 10), new Date(2026, 11, 17))).toEqual(['10 Dec', '17 Dec 2026']);
  });
});
