import { hiscoreDiff } from '@osrs-tracker/hiscores';
import { HiscoreDiff, HiscoreEntry, SkillEnum, skillLevel } from '@osrs-tracker/models';
import { BOSSES } from './activity-categories';
import { isLong } from './period';
import { trackedDay } from './tracked-day';

const DAY = 24 * 60 * 60 * 1000;

/** Dated by the day (`trackedDay`) that starts at the older of the two checks */
export interface Gains extends HiscoreDiff {
  /** The days they cover: 1, or more across a gap in the history (the player was off the hiscores or not checked) */
  days: number;
}

interface LevelGain {
  skill: string;
  from: number;
  to: number;
}

export interface PeriodSummary {
  xp: number;
  /** XP gained in the `days` before that, `undefined` when the history doesn't cover them day for day */
  previousXp?: number;
  /**
   * The day (`trackedDay`) the gains count from, when it isn't `days` days back: the history is shorter, or has a gap
   * there
   */
  since?: Date;
  levels: LevelGain[];
  bossKills: number;
  mostKilled?: { name: string; kills: number };
}

export function dailyGains(current: HiscoreEntry, history: HiscoreEntry[]): Gains[] {
  const ages = checkAges(current, history);
  let newer = current;
  return history.map((entry, i) => {
    const gains = {
      ...hiscoreDiff(newer, entry),
      date: trackedDay(entry.date, entry.scrapingOffset),
      days: Math.max(1, ages[i] - (ages[i - 1] ?? -1)),
    };
    newer = entry;
    return gains;
  });
}

/**
 * `dailyGains` per week, for a history that goes on in weekly checks: they count from the oldest check of each UTC week
 * (from Monday), which is the one the API keeps, so the weeks of daily checks read the same.
 */
export function weeklyGains(current: HiscoreEntry, history: HiscoreEntry[]): Gains[] {
  const ages = checkAges(current, history);
  const weeks: Gains[] = [];
  let newer = current;
  // the live hiscores are in the day after the newest check; that check itself, in their place, starts a day
  let newerAge = current === history[0] ? 0 : -1;
  history.forEach((entry, i) => {
    const weekGoesOn = i + 1 < history.length && weekOf(history[i + 1]) === weekOf(entry);
    if (entry === current || weekGoesOn) return;
    weeks.push({
      ...hiscoreDiff(newer, entry),
      date: trackedDay(entry.date, entry.scrapingOffset),
      days: Math.max(1, ages[i] - newerAge),
    });
    newer = entry;
    newerAge = ages[i];
  });
  return weeks;
}

export function periodStart(
  current: HiscoreEntry,
  history: HiscoreEntry[],
  days: number,
): { index: number; days: number } {
  const ages = checkAges(current, history);
  const found = ages.findIndex(age => age >= days);
  const index = found === -1 ? history.length - 1 : found;
  return { index, days: ages[index] };
}

export function periodSummary(current: HiscoreEntry, history: HiscoreEntry[], days: number): PeriodSummary | undefined {
  // the current stats can be the newest entry itself
  const entries = history[0] === current ? history : [current, ...history];
  if (entries.length < 2) return undefined;

  const start = periodStart(current, history, days);
  const baseline = history[start.index];
  const diff = hiscoreDiff(current, baseline);

  // diff values are never null, and cover the skills and activities of both entries
  const levels = Object.entries(diff.skills)
    .filter(([name, skill]) => name !== SkillEnum.Overall && skill.level > 0)
    .map(([name, skill]) => {
      const to = skillLevel(current.skills[name]);
      return { skill: name, from: to - skill.level, to };
    });

  const bosses = Object.entries(diff.activities)
    .filter(([name, activity]) => BOSSES.has(name) && activity.score > 0)
    .map(([name, activity]) => ({ name, score: activity.score }));
  const mostKilled = bosses.reduce<(typeof bosses)[number] | undefined>(
    (most, boss) => (!most || boss.score > most.score ? boss : most),
    undefined,
  );

  // a long period starts at a weekly check, up to 6 days before its first day
  const whole = isLong(days) ? start.days >= days && start.days < days + 7 : start.days === days;

  // only periods of the same length compare
  const previous = whole && !isLong(days) ? periodStart(current, history, days * 2) : undefined;
  const previousXp =
    previous?.days === days * 2 ? overallXp(hiscoreDiff(baseline, history[previous.index])) : undefined;

  return {
    xp: overallXp(diff),
    previousXp,
    since: whole ? undefined : trackedDay(baseline.date, baseline.scrapingOffset),
    levels,
    bossKills: bosses.reduce((total, boss) => total + boss.score, 0),
    mostKilled: mostKilled && { name: mostKilled.name, kills: mostKilled.score },
  };
}

export function totalGains(days: Gains[], kind: 'skills' | 'activities'): ReadonlyMap<string, number> {
  const totals = new Map<string, number>();
  for (const day of days) {
    const gains =
      kind === 'skills'
        ? Object.entries(day.skills).map(([name, { xp }]) => [name, xp] as const)
        : Object.entries(day.activities).map(([name, { score }]) => [name, score] as const);
    for (const [name, gain] of gains) if (gain > 0) totals.set(name, (totals.get(name) ?? 0) + gain);
  }
  return totals;
}

/**
 * How many days before the current stats each stored entry was checked. The checks are whole days apart, give or take
 * how long a check took; the live hiscores fall somewhere in the day after the newest check.
 */
function checkAges(current: HiscoreEntry, history: HiscoreEntry[]): number[] {
  const newest = history[0]?.date.getTime() ?? 0;
  const sinceNewest = current === history[0] ? 0 : Math.max(0, Math.floor((current.date.getTime() - newest) / DAY));
  return history.map(entry => sinceNewest + Math.round((newest - entry.date.getTime()) / DAY));
}

/** Counts the UTC weeks from Monday (1970 started on a Thursday) */
function weekOf(entry: HiscoreEntry): number {
  return Math.floor((entry.date.getTime() / DAY + 3) / 7);
}

function overallXp(diff: HiscoreDiff): number {
  return Math.max(0, diff.skills[SkillEnum.Overall].xp);
}
