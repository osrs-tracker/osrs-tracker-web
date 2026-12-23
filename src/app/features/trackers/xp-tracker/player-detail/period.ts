import { format, isThisYear } from 'date-fns';

/** The days the daily checks are kept, and the periods they're enough for */
export const DAILY_PERIODS = [7, 30, 60, 90] as const;
export type DailyPeriod = (typeof DAILY_PERIODS)[number];

/** Ten years: longer than any history */
export const ALL_HISTORY = 3650;
export type Period = DailyPeriod | 180 | 365 | typeof ALL_HISTORY;

/** From one check per week, the only ones kept that long */
export function isLong(period: number): boolean {
  return period > 90;
}

/**
 * The periods to offer for a history of `historyDays`. A longer one comes a week after the history passes the one
 * before it, so it always adds a weekly check to what that one shows. 60 days make room for the first of them.
 */
export function periodsFor(historyDays: number): Period[] {
  const longerThan = (days: number): boolean => historyDays > days + 7;
  if (!longerThan(90)) return [...DAILY_PERIODS];
  if (!longerThan(180)) return [7, 30, 90, 180];
  return longerThan(365) ? [7, 30, 90, 180, 365, ALL_HISTORY] : [7, 30, 90, 180, 365];
}

/** `picked`, or when it isn't offered the next longer one, which includes it, or else the longest */
export function offeredPeriod(picked: Period, periods: Period[]): Period {
  return periods.find(period => period >= picked) ?? periods.at(-1)!;
}

/** "last 7 days" */
export function periodName(period: Period): string {
  if (period === 180) return 'last 6 months';
  if (period === 365) return 'last 12 months';
  return period === ALL_HISTORY ? 'over all history' : `last ${period} days`;
}

/** "5 Oct", with the year when it isn't this year */
export function dayLabel(date: Date | number): string {
  return format(date, isThisYear(date) ? 'd MMM' : 'd MMM yyyy');
}
