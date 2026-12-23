const HOUR = 60 * 60 * 1000;

/**
 * The day of a player's history that `date` falls in, as the visitor's own midnight, so the labels, the chart's axis
 * and the server all show the same day in every time zone.
 *
 * Days run from one daily check to the next, not from the visitor's midnight: the UTC days at 00:00 UTC, moved by the
 * tracking offset. A check at 23:00 UTC (offset -1) starts the next date's day.
 */
export function trackedDay(date: Date, scrapingOffset: number): Date {
  const start = new Date(date.getTime() - scrapingOffset * HOUR);
  return new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
}
