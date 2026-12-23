import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ActivityEnum, HiscoreEntry, SkillEnum, skillProgress } from '@osrs-tracker/models';
import { Segmented, SegmentedOption } from '@app/common/ui/controls/segmented';
import { ChartDisplay, ChartDisplaySwitch } from '@app/common/charts/chart-display-switch';
import { LoadError } from '@app/common/ui/loading/load-error';
import { Skeleton } from '@app/common/ui/loading/skeleton';
import { Icon } from '@app/common/icon/icon';
import { formatNumberLegible, formatWhole } from '@app/common/format/number-format';
import { ActivityChart } from './activity-chart';
import { CHART_CATEGORIES } from './chart-categories';
import { activitySeries, xpGainedSeries } from './log-chart-series';
import { XpGainedChart } from './xp-gained-chart';
import { Gains } from '../player-summary';
import { ALL_HISTORY, dayLabel, isLong, Period, periodName } from '../period';
import { ActivityView, ChartView, PlayerView } from '../player-view';
import { LucideClock } from '@lucide/angular';

const TITLES: Record<ChartView, string> = {
  skills: 'XP',
  bosses: 'Bosses',
  raids: 'Raids',
  clues: 'Clues',
  minigames: 'Minigames',
};

const LONG_LABELS: Partial<Record<Period, string>> = { 180: '6M', 365: '1Y', [ALL_HISTORY]: 'All' };

interface CategoryCopy {
  title: string;
  noun: string;
  icon: ChartHeading['icon'];
  single: (name: string) => string;
  scoreLabel: string;
}

const CATEGORY_COPY: Record<Exclude<ActivityView, 'minigames'>, CategoryCopy> = {
  bosses: {
    title: 'Boss kills',
    noun: 'bosses',
    icon: { name: 'combat', activity: false },
    single: name => `${name} kills`,
    scoreLabel: 'Kill count',
  },
  raids: {
    title: 'Raids completed',
    noun: 'raids',
    icon: { name: ActivityEnum.ChambersOfXeric, activity: true },
    single: name => `${name} completions`,
    scoreLabel: 'Completed',
  },
  clues: {
    title: 'Clues completed',
    noun: 'tiers',
    icon: { name: ActivityEnum.ClueScrollsMaster, activity: true },
    // "Clue Scrolls (hard)" becomes "Hard clues completed"
    single: name =>
      `${name.replace(/^.*\((\w)(\w*)\)$/, (_, first: string, rest: string) => first.toUpperCase() + rest)} clues completed`,
    scoreLabel: 'Completed',
  },
};

interface ChartHeading {
  icon: { name: string; skill?: boolean; activity?: boolean };
  title: string;
  sub: string;
  total: string;
}

@Component({
  selector: 'player-chart',
  template: `
    <div class="card-header">
      <h2 #cardTitle class="text-xl font-bold text-strong">{{ title() }}</h2>
      <!-- also while a longer period loads, so the header keeps its place -->
      @if (state() !== 'empty') {
        <!--
          On phones the periods get a row of their own, under the title and the switch. On tablets too with more than
          four, which don't fit beside the switch there. Not hydrated: at another tracking time than the server's the
          browser starts with fewer periods, and Angular put the later ones in the server's buttons in the wrong order.
        -->
        @let ownRow = periods().length > 4;
        <div class="flex flex-wrap gap-2" [class]="ownRow ? 'max-lg:contents' : 'max-sm:contents'">
          <segmented
            ngSkipHydration
            stretch
            [class]="ownRow ? 'max-lg:order-last max-lg:w-full' : 'max-sm:order-last max-sm:w-full'"
            label="Period"
            [options]="periods()"
            [value]="playerView.period()"
            (valueChange)="playerView.setPeriod($event)"
          />
          <chart-display-switch chart="player_chart" [bars]="!!activityView()" [(display)]="display" />
        </div>
      }
    </div>

    @switch (state()) {
      @case ('loading') {
        <span class="sr-only">Loading the chart</span>
        <div class="flex flex-col grow min-h-0 gap-4 p-card" aria-hidden="true">
          <div class="flex items-center gap-3">
            <skeleton class="size-11 rounded-xl" />
            <div class="flex flex-col grow gap-2">
              <skeleton class="h-4 w-37.5" />
              <skeleton class="h-3 w-27.5" />
            </div>
            <skeleton class="h-7 w-24 rounded-lg" />
          </div>
          <skeleton class="h-55 lg:h-auto lg:grow rounded-xl" />
          <div class="flex flex-wrap gap-2">
            @for (width of ['w-24', 'w-21', 'w-23', 'w-26', 'w-22', 'w-20']; track $index) {
              <skeleton class="h-9 rounded-full" [class]="width" />
            }
          </div>
        </div>
      }
      @case ('empty') {
        <div class="flex flex-col grow items-center justify-center gap-4 px-card py-8 text-center">
          <span class="flex items-center justify-center size-16 rounded-full bg-ground text-accent" aria-hidden="true">
            <svg lucideClock class="size-7.5" />
          </span>
          <div class="flex flex-col items-center gap-2">
            <h3 class="text-xl font-bold text-strong">No gains yet</h3>
            <p class="max-w-md text-base/6 text-muted">{{ emptyText() }}</p>
          </div>
        </div>
      }
      @case ('ready') {
        <div class="flex flex-col grow min-h-0 gap-4 p-card">
          @let h = heading();
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="flex items-center justify-center size-11 shrink-0 rounded-xl bg-inner">
                <img
                  class="max-h-7 max-w-7"
                  icon
                  alt=""
                  [name]="h.icon.name"
                  [skill]="!!h.icon.skill"
                  [activity]="!!h.icon.activity"
                />
              </span>
              <div class="flex flex-col gap-1 min-w-0">
                <h3 class="text-lg/6 font-bold text-strong">{{ h.title }}</h3>
                <span class="text-sm text-muted">{{ h.sub }}</span>
              </div>
            </div>
            <span class="text-3xl font-bold text-strong tabular-nums">{{ h.total }}</span>
          </div>
          @if (cutShort()) {
            <load-error
              inline
              class="flex min-w-0"
              source="player-chart-period"
              message="Couldn't load the older days"
              [retryFocus]="cardTitle"
              (retry)="retry.emit()"
            />
          }

          @if (activityView(); as category) {
            <activity-chart
              [data]="diffs()"
              [category]="category"
              [minigame]="minigame()"
              [tableCaption]="h.title + (weekly() ? ' per week, ' : ' per day, ') + period() + ', newest first'"
              [weekly]="weekly()"
              [display]="display()"
            />
          } @else {
            <xp-gained-chart
              [data]="diffs()"
              [tableCaption]="'XP gained per ' + (weekly() ? 'week, ' : 'day, ') + period() + ', newest first'"
              [weekly]="weekly()"
              [display]="display()"
            />
          }
        </div>
      }
    }
  `,
  // From lg, as tall as the Skills tab beside it (also its placeholder's height in player-detail.html); a minimum, so
  // larger text spacing grows the card instead of clipping the legend
  host: { class: 'flex flex-col min-w-0 rounded-2xl bg-card overflow-hidden lg:min-h-107.25' },
  imports: [ActivityChart, ChartDisplaySwitch, Icon, LoadError, Segmented, Skeleton, XpGainedChart, LucideClock],
})
export class PlayerChart {
  readonly playerView = inject(PlayerView);

  readonly periods = computed<SegmentedOption<Period>[]>(() =>
    this.playerView.periods().map(period => ({
      value: period,
      label: LONG_LABELS[period] ?? `${period}D`,
      title: periodName(period).replace(/^./, first => first.toUpperCase()),
    })),
  );
  /** One point per week instead of per day */
  readonly weekly = computed(() => isLong(this.playerView.period()));

  readonly diffs = input.required<Gains[]>();
  readonly current = input<HiscoreEntry>();
  /** Where the diffs start, when it isn't the period's first day: the history is shorter, or has a gap there */
  readonly since = input<Date>();
  /** The diffs' dates, for a player who left the hiscores: their last days aren't the last days */
  readonly savedPeriod = input<string>();
  /** `empty` until there's a second entry to compare with */
  readonly state = input.required<'loading' | 'empty' | 'ready'>();
  readonly emptyText = input('');
  /** The period's older days failed to load */
  readonly cutShort = input(false);
  readonly retry = output<void>();
  readonly minigame = input<string>();

  /** Kept across tabs, skills and periods */
  readonly display = signal<ChartDisplay>('chart');

  readonly title = computed(() => TITLES[this.playerView.chart()]);
  readonly activityView = computed(() => {
    const chart = this.playerView.chart();
    return chart === 'skills' ? undefined : chart;
  });

  readonly period = computed(() => {
    const since = this.since();
    const saved = this.savedPeriod();
    if (saved) return saved;
    return since ? `since ${dayLabel(since)}` : periodName(this.playerView.period());
  });

  readonly heading = computed(() => {
    const period = this.period();
    const view = this.activityView();
    return view ? this.activityHeading(view, period) : this.xpHeading(period);
  });

  private xpHeading(period: string): ChartHeading {
    const skills = [...this.playerView.skills()];
    const xp = xpGainedSeries(this.diffs(), skills).reduce((sum, series) => sum + series.total, 0);
    const total = xp ? `+${formatNumberLegible(xp)}` : 'No XP';

    if (skills.length > 1) {
      const icon = { name: SkillEnum.Overall, skill: true };
      return { icon, title: `${skills.length} skills compared`, sub: `Combined, ${period}`, total };
    }

    const [name] = skills;
    if (name === SkillEnum.Overall) {
      return { icon: { name, skill: true }, title: 'Total XP gained', sub: `All skills, ${period}`, total };
    }

    const icon = { name, skill: true };
    const title = `${name} XP gained`;
    const current = this.current();
    if (!current) return { icon, title, sub: period, total };

    const { level, percentToNextLevel } = skillProgress(current.skills[name]);
    const progress =
      percentToNextLevel === null
        ? 'Level 99 · '
        : `Level ${level} · ${Math.floor(percentToNextLevel)}% to ${level + 1} · `;
    return { icon, title, sub: progress + period, total };
  }

  private activityHeading(view: ActivityView, period: string): ChartHeading {
    const series = activitySeries(this.diffs(), CHART_CATEGORIES[view]);
    const hidden = this.playerView.hidden();
    const shown =
      view === 'minigames'
        ? series.filter(({ name }) => name === this.minigame())
        : series.filter(({ name }) => !hidden.has(name));
    const sum = shown.reduce((total, { total: gained }) => total + gained, 0);
    const total = sum ? formatWhole(sum, true) : 'None';
    const score = (name: string): string => {
      const current = this.current();
      const value = current?.activities[name]?.score;
      return value != null ? formatWhole(value) : '–';
    };

    if (view === 'minigames') {
      const name = this.minigame();
      if (!name) {
        const icon = { name: ActivityEnum.RiftsClosed, activity: true };
        return { icon, title: 'Minigames', sub: `No running totals gained · ${period}`, total };
      }
      const sub = `Total ${score(name)} · ${period}, one minigame at a time`;
      return { icon: { name, activity: true }, title: name, sub, total };
    }

    const copy = CATEGORY_COPY[view];
    if (shown.length === 1) {
      const [{ name }] = shown;
      const sub = `${copy.scoreLabel} ${score(name)} · ${period}`;
      return { icon: { name, activity: true }, title: copy.single(name), sub, total };
    }

    const count = !series.length
      ? `No ${copy.noun} with gains`
      : shown.length === series.length
        ? `All ${series.length} ${copy.noun} with gains`
        : `${shown.length} of ${series.length} ${copy.noun} with gains`;
    return { icon: copy.icon, title: copy.title, sub: `${count} · ${period}`, total };
  }
}
