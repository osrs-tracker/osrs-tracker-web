import { Pipe, PipeTransform } from '@angular/core';
import { format, isSameDay, subDays } from 'date-fns';
import { trackedDay } from '../tracked-day';

/** For a `trackedDay`: "Today" is the one running now at the offset, which can differ from the visitor's own date */
@Pipe({
  name: 'shortDate',
})
export class ShortDatePipe implements PipeTransform {
  transform(day: Date, scrapingOffset: number): string {
    const today = trackedDay(new Date(), scrapingOffset);
    const label = format(day, 'EEE d MMM');

    if (isSameDay(day, today)) return `Today · ${label}`;
    if (isSameDay(day, subDays(today, 1))) return `Yesterday · ${label}`;
    return label;
  }
}
