import { computed, inject, Service, Signal, signal } from '@angular/core';
import { SkillEnum } from '@osrs-tracker/models';
import { AnalyticsService } from '@app/common/analytics/analytics-service';
import { DailyPeriod, offeredPeriod, Period, periodsFor } from './period';

/** Other holds Clues and Minigames, one grid above the other */
export type TopTab = 'skills' | 'bosses' | 'raids' | 'other';
export type ChartView = Exclude<TopTab, 'other'> | 'clues' | 'minigames';
export type ActivityView = Exclude<ChartView, 'skills'>;

@Service({ autoProvided: false })
export class PlayerView {
  private readonly analyticsService = inject(AnalyticsService);

  readonly top = signal<TopTab>('skills');
  readonly chart = signal<ChartView>('skills');
  readonly #pickedPeriod = signal<Period>(7);
  readonly #historyDays = signal<Signal<number> | undefined>(undefined);
  /** The periods to choose from, which follow how far the history goes back */
  readonly periods = computed(() => periodsFor(this.#historyDays()?.() ?? 0));
  /** The picked one is kept, so it's back when it's only gone until the history's start is known */
  readonly period = computed(() => offeredPeriod(this.#pickedPeriod(), this.periods()));
  /** Apart from the chart's period; 7 is what the page loads first */
  readonly milestonePeriod = signal<DailyPeriod>(7);

  readonly skills = signal<ReadonlySet<string>>(new Set([SkillEnum.Overall]));
  readonly hidden = signal<ReadonlySet<string>>(new Set());
  readonly minigame = signal<string | undefined>(undefined);

  connect(historyDays: Signal<number>): void {
    this.#historyDays.set(historyDays);
  }

  setPeriod(period: Period): void {
    this.#pickedPeriod.set(period);
    this.analyticsService.trackOption('chart_period', period);
  }

  setMilestonePeriod(period: DailyPeriod): void {
    this.milestonePeriod.set(period);
    this.analyticsService.trackOption('milestone_period', period);
  }

  showTop(tab: TopTab): void {
    this.analyticsService.trackOption('hiscores_tab', tab);
    this.top.set(tab);
    this.showChart(tab === 'other' ? 'clues' : tab);
  }

  toggleSkill(skill: string): void {
    if (skill === SkillEnum.Overall) this.setSkills(new Set());
    else this.setSkills(toggled(new Set([...this.skills()].filter(name => name !== SkillEnum.Overall)), skill));

    if (this.skills().has(skill)) this.analyticsService.trackOption('chart_skill', skill);
  }

  setSkills(skills: ReadonlySet<string>): void {
    this.skills.set(skills.size ? skills : new Set([SkillEnum.Overall]));
    this.chart.set('skills');
  }

  keepSkills(gains: ReadonlyMap<string, number>): void {
    const kept = [...this.skills()].filter(name => name === SkillEnum.Overall || gains.has(name));
    if (kept.length < this.skills().size) this.skills.set(new Set(kept.length ? kept : [SkillEnum.Overall]));
  }

  pickActivity(view: ActivityView, activity: string): void {
    if (view === 'minigames') {
      this.minigame.set(activity);
      this.chart.set(view);
    } else if (this.chart() === view) {
      this.hidden.update(hidden => toggled(hidden, activity));
    } else {
      this.showChart(view);
    }

    if (!this.hidden().has(activity)) this.analyticsService.trackOption('chart_activity', activity);
  }

  private showChart(view: ChartView): void {
    this.chart.set(view);
    this.hidden.set(new Set());
  }
}

function toggled(set: ReadonlySet<string>, name: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(name)) next.add(name);
  return next;
}
