import { ChartOptions } from 'chart.js';
import { format } from 'date-fns';
import { timeBinLabel } from '@app/common/charts/time-bins';
import { LogPoint } from './log-chart-series';
import { MARKER_HEIGHT, MARKER_WIDTH, TooltipMarkers } from './tooltip-markers';

export function logChartOptions<TType extends 'line' | 'bar'>(markers: TooltipMarkers): ChartOptions<TType> {
  // typed as a bar chart's: the options used here have the same shape for line charts
  const options: ChartOptions<'bar'> = {
    scales: {
      x: {
        time: { unit: 'day', displayFormats: { day: 'd MMM' } },
        // room between the day labels, so narrow charts skip some instead of crowding them
        ticks: {
          autoSkipPadding: 16,
          // over more than a year, a day says less than its year
          callback: (time, _, ticks) =>
            format(time, +ticks.at(-1)!.value - +ticks[0].value > 380 * 864e5 ? 'MMM yyyy' : 'd MMM'),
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
            const { x, from } = item.raw as LogPoint;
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
