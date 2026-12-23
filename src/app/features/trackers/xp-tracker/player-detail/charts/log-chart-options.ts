import { ChartOptions, Scale } from 'chart.js';
import { format } from 'date-fns';
import { timeBinLabel } from '@app/common/charts/time-bins';
import { LogPoint, weekLabel } from './log-chart-series';
import { MARKER_HEIGHT, MARKER_WIDTH, TooltipMarkers } from './tooltip-markers';

/** Just over a year: the same day twice on one axis needs its year */
const YEARS_SPAN = 380 * 24 * 60 * 60 * 1000;

export function logChartOptions<TType extends 'line' | 'bar'>(
  markers: TooltipMarkers,
  weekly: () => boolean,
): ChartOptions<TType> {
  // typed as a bar chart's: the options used here have the same shape for line charts
  const options: ChartOptions<'bar'> = {
    scales: {
      x: {
        time: { unit: 'day', displayFormats: { day: 'd MMM' } },
        // room between the day labels, so narrow charts skip some instead of crowding them
        ticks: {
          autoSkipPadding: 16,
          callback(this: Scale, time) {
            return format(time, this.max - this.min > YEARS_SPAN ? 'MMM yyyy' : 'd MMM');
          },
        },
      },
      y: { beginAtZero: true },
    },
    plugins: {
      tooltip: {
        filter: item => item.parsed.y! > 0,
        usePointStyle: true,
        boxWidth: MARKER_WIDTH,
        boxHeight: MARKER_HEIGHT,
        boxPadding: 4,
        callbacks: {
          title: ([item]) => {
            if (!item) return '';
            const point = item.raw as LogPoint;
            if (weekly()) return weekLabel(point);
            const { x, from } = point;
            const day = timeBinLabel(x, 'day');
            return from === undefined ? day : `${timeBinLabel(from, 'day')} – ${day}`;
          },
          labelPointStyle: context => ({
            pointStyle: markers.get(context.dataset.borderColor as string, context.dataset.label!),
            rotation: 0,
          }),
        },
      },
    },
  };
  return options as unknown as ChartOptions<TType>;
}
