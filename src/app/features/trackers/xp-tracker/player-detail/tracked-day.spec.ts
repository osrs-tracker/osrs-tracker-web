import { format } from 'date-fns';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShortDatePipe } from './charts/short-date-pipe';
import { trackedDay } from './tracked-day';

describe.each(['America/Los_Angeles', 'Europe/Amsterdam', 'Pacific/Auckland'])('trackedDay in %s', timeZone => {
  beforeEach(() => {
    vi.stubEnv('TZ', timeZone);
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    ['2026-10-14T00:00:20Z', 0, 'Wed 14 Oct'],
    ['2026-10-14T23:59:59Z', 0, 'Wed 14 Oct'],
    // midnight in Amsterdam in winter, in Los Angeles in winter and in Auckland (without daylight saving time)
    ['2026-10-13T23:00:20Z', -1, 'Wed 14 Oct'],
    ['2026-10-14T08:00:20Z', 8, 'Wed 14 Oct'],
    ['2026-10-13T12:00:20Z', -12, 'Wed 14 Oct'],
    // the last hour before that day's next check
    ['2026-10-14T22:30:00Z', -1, 'Wed 14 Oct'],
  ])('dates %s at offset %i %s', (date, offset, day) => {
    expect(format(trackedDay(new Date(date), offset), 'EEE d MMM')).toBe(day);
  });

  it('calls the day that runs now today, whatever the date is for the visitor', () => {
    const shortDate = (day: string, offset: number) =>
      new ShortDatePipe().transform(trackedDay(new Date(day), offset), offset);

    for (const now of ['2026-10-14T00:30:00Z', '2026-10-14T23:30:00Z']) {
      vi.setSystemTime(now);
      expect(shortDate('2026-10-14T00:00:20Z', 0)).toBe('Today · Wed 14 Oct');
      expect(shortDate('2026-10-13T00:00:20Z', 0)).toBe('Yesterday · Tue 13 Oct');
      expect(shortDate('2026-10-12T00:00:20Z', 0)).toBe('Mon 12 Oct');
    }
    expect(shortDate('2026-10-14T23:00:20Z', -1)).toBe('Today · Thu 15 Oct');
  });
});
