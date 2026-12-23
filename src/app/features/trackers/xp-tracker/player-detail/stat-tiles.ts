import { HiscoreSkill } from '@osrs-tracker/models';
import { formatNumberLegible, formatSign, formatWhole } from '@app/common/format/number-format';
import { PeriodSummary } from './player-summary';
import { dayLabel, Period, periodLength, periodName } from './period';

export interface StatTileView {
  label: string;
  value: string;
  sub: string;
  /** For narrow tiles */
  subShort?: string;
  tone: 'muted' | 'up' | 'down';
  tip?: string;
  /** The whole line, for when it's cut off; one item per line */
  subTip?: string;
  comparisonFailed?: boolean;
}

/** The dates a gone player's stats are from: they're no longer today's */
export interface SavedDates {
  /** "29 Sep to 6 Oct", the period's checks */
  period: string;
  /** "6 Oct", the newest check */
  newest: string;
}

export function statTilesFor(
  overall: HiscoreSkill,
  summary: PeriodSummary | undefined,
  period: Period,
  comparisonFailed = false,
  /** `rankLabel` of the player's type */
  rankLabel = 'Rank',
  saved?: SavedDates,
): StatTileView[] {
  const totalLevel = totalLevelTile(overall, rankLabel, saved);
  const xpLabel = periodLabel(period, summary?.since, saved);
  if (!summary) {
    return [
      totalLevel,
      { label: xpLabel, value: '–', sub: saved ? 'Only one check' : 'From the next check', tone: 'muted' },
      { label: 'Levels gained', value: '–', sub: '', tone: 'muted' },
      { label: 'Boss kills', value: '–', sub: '', tone: 'muted' },
    ];
  }

  const levelCount = summary.levels.reduce((total, { from, to }) => total + to - from, 0);
  const levels = summary.levels.map(({ skill, from, to }) => `${skill} ${from} → ${to}`);
  const comparison = saved ? { sub: saved.period, tone: 'muted' as const } : periodComparison(summary, period);
  const mostKilled = summary.mostKilled
    ? `Most: ${summary.mostKilled.name} (${formatWhole(summary.mostKilled.kills)})`
    : '';
  return [
    totalLevel,
    {
      label: xpLabel,
      value: formatNumberLegible(summary.xp),
      tip: `${formatWhole(summary.xp)} XP`,
      // a period cut short by the history's start or a gap has nothing to compare with anyway
      ...(comparisonFailed && !saved && !summary.since && summary.previousXp === undefined
        ? { sub: '', tone: 'muted', comparisonFailed }
        : { ...comparison, subTip: comparison.sub }),
    },
    {
      label: 'Levels gained',
      value: String(levelCount),
      sub: levels.join(', '),
      subTip: levels.join('\n'),
      tone: 'muted',
    },
    {
      label: 'Boss kills',
      value: formatWhole(summary.bossKills),
      sub: mostKilled,
      subTip: mostKilled,
      tone: 'muted',
    },
  ];
}

export function failedStatTilesFor(
  overall: HiscoreSkill | undefined,
  period: Period,
  rankLabel = 'Rank',
): StatTileView[] {
  const notLoaded = (label: string): StatTileView => ({ label, value: '–', sub: 'Not loaded', tone: 'muted' });
  return [
    overall ? totalLevelTile(overall, rankLabel) : notLoaded('Total level'),
    notLoaded(`XP ${periodName(period)}`),
    notLoaded('Levels gained'),
    notLoaded('Boss kills'),
  ];
}

function periodLabel(period: Period, since: Date | undefined, saved: SavedDates | undefined): string {
  // the dates are in the line under the number
  if (saved) return since ? 'XP gained' : `XP in ${periodLength(period)}`;
  return since ? `XP since ${dayLabel(since)}` : `XP ${periodName(period)}`;
}

function totalLevelTile(overall: HiscoreSkill, rankLabel: string, saved?: SavedDates): StatTileView {
  const rank = overall.rank !== null ? `${rankLabel} ${formatWhole(overall.rank)}` : undefined;
  const line = rank && saved ? `${rank} on ${saved.newest}` : rank;
  const short = rank?.replace('Hardcore Worlds', 'HCW');
  return {
    label: 'Total level',
    value: formatWhole(overall.level),
    sub: line ?? 'Unranked',
    subShort: short === line ? undefined : short,
    subTip: line,
    tone: 'muted',
  };
}

/** 90 days back is as far as the daily history goes, so only 7D and 30D compare */
function periodComparison(summary: PeriodSummary, period: Period): Pick<StatTileView, 'sub' | 'tone'> {
  const { xp, previousXp } = summary;
  const previous = period === 7 ? 'week' : `${period} days`;
  if (previousXp === undefined) return { sub: '', tone: 'muted' };
  if (!previousXp)
    return { sub: xp ? `None the ${previous} before` : `None the ${previous} before either`, tone: 'muted' };

  const change = Math.round(((xp - previousXp) / previousXp) * 100);
  if (!change) return { sub: `Same as previous ${previous}`, tone: 'muted' };
  return {
    sub: `${formatSign(change, 'exceptZero')}${Math.abs(change)}% vs previous ${previous}`,
    tone: change > 0 ? 'up' : 'down',
  };
}
