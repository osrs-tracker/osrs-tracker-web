import { ActivityEnum, SkillEnum } from '@osrs-tracker/models';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Gains } from '../player-summary';
import { activitySeries, logTableRows, xpGainedSeries } from './log-chart-series';

const diff = (
  day: number,
  skills: Record<string, number>,
  activities: Record<string, number> = {},
  days = 1,
): Gains => ({
  date: new Date(2026, 9, day),
  scrapingOffset: 0,
  days,
  skills: Object.fromEntries(Object.entries(skills).map(([name, xp]) => [name, { xp, level: 0, rank: 0 }])),
  activities: Object.fromEntries(Object.entries(activities).map(([name, score]) => [name, { score, rank: 0 }])),
});

describe('xpGainedSeries', () => {
  it('adds up the daily gains oldest first, without Overall or skills that gained nothing', () => {
    const diffs = [
      diff(3, { [SkillEnum.Overall]: 300, [SkillEnum.Attack]: 100, [SkillEnum.Magic]: 200 }),
      diff(2, { [SkillEnum.Overall]: 0, [SkillEnum.Attack]: 0, [SkillEnum.Magic]: 0 }),
      diff(1, { [SkillEnum.Overall]: 50, [SkillEnum.Attack]: 50, [SkillEnum.Magic]: 0, [SkillEnum.Cooking]: -1 }),
    ];

    expect(xpGainedSeries(diffs).map(({ name, total, points }) => [name, total, points.map(p => p.y)])).toEqual([
      [SkillEnum.Magic, 200, [0, 0, 200]],
      [SkillEnum.Attack, 150, [50, 50, 150]],
    ]);
  });

  it('lists the skills of every diff by default, counting a skill missing from a diff as no gain', () => {
    // Sailing is only in the newest diff, as if Jagex added it that day
    const diffs = [
      diff(2, { [SkillEnum.Overall]: 30, [SkillEnum.Attack]: 10, [SkillEnum.Sailing]: 20 }),
      diff(1, { [SkillEnum.Overall]: 5, [SkillEnum.Attack]: 5 }),
    ];

    expect(xpGainedSeries(diffs).map(({ name, points }) => [name, points.map(p => p.y)])).toEqual([
      [SkillEnum.Sailing, [0, 20]],
      [SkillEnum.Attack, [5, 15]],
    ]);
  });

  it('puts the gains across a gap in the history on its last day', () => {
    const diffs = [diff(8, { [SkillEnum.Attack]: 10 }), diff(3, { [SkillEnum.Attack]: 500 }, {}, 5)];

    expect(xpGainedSeries(diffs)[0].points).toEqual([
      { x: new Date(2026, 9, 7).getTime(), y: 500, from: new Date(2026, 9, 3).getTime() },
      { x: new Date(2026, 9, 8).getTime(), y: 510 },
    ]);
  });
});

describe('activitySeries', () => {
  it('keeps the activities of the category that have a score, largest first', () => {
    const category = new Set([ActivityEnum.Zulrah, ActivityEnum.Vorkath, ActivityEnum.Kraken]);
    const diffs = [
      diff(
        2,
        {},
        {
          [ActivityEnum.Zulrah]: 5,
          [ActivityEnum.Vorkath]: 1,
          [ActivityEnum.Kraken]: 2,
          [ActivityEnum.SoulWarsZeal]: 900,
        },
      ),
      diff(1, {}, { [ActivityEnum.Zulrah]: 5, [ActivityEnum.Vorkath]: 1, [ActivityEnum.Kraken]: 0 }),
    ];

    expect(
      activitySeries(diffs, category).map(({ name, total, points }) => [name, total, points.map(p => p.y)]),
    ).toEqual([
      [ActivityEnum.Zulrah, 10, [5, 5]],
      [ActivityEnum.Vorkath, 2, [1, 1]],
      [ActivityEnum.Kraken, 2, [0, 2]],
    ]);
  });
});

describe('logTableRows', () => {
  it("gives a row per day, newest first, with each cumulative series' gain that day", () => {
    const diffs = [
      diff(3, { [SkillEnum.Attack]: 100, [SkillEnum.Magic]: 2_000 }),
      diff(2, { [SkillEnum.Attack]: 0, [SkillEnum.Magic]: 0 }),
      diff(1, { [SkillEnum.Attack]: 50, [SkillEnum.Magic]: 0 }),
    ];

    expect(logTableRows(xpGainedSeries(diffs), { cumulative: true }).map(row => row.cells)).toEqual([
      ['Sat 3 Oct', '2,000', '100'],
      ['Fri 2 Oct', '0', '0'],
      ['Thu 1 Oct', '0', '50'],
    ]);
  });

  it('spans a gap in the history, and takes per-day series as they are', () => {
    const diffs = [diff(5, {}, { [ActivityEnum.Zulrah]: 3 }, 3), diff(1, {}, { [ActivityEnum.Zulrah]: 2 })];
    const zulrah = activitySeries(diffs, new Set([ActivityEnum.Zulrah]));

    expect(logTableRows(zulrah).map(row => row.cells)).toEqual([
      ['5 Oct – 7 Oct', '3'],
      ['Thu 1 Oct', '2'],
    ]);
    expect(logTableRows([])).toEqual([]);
  });

  describe('per week', () => {
    afterEach(() => vi.useRealTimers());

    it("gives a week's days, with the year when it isn't this year", () => {
      vi.useFakeTimers({ now: new Date(2027, 0, 6, 12), toFake: ['Date'] });
      const week = (start: Date, days = 7): Gains => ({
        ...diff(1, {}, { [ActivityEnum.Zulrah]: 1 }, days),
        date: start,
      });
      const diffs = [
        week(new Date(2027, 0, 11), 1),
        week(new Date(2027, 0, 4)),
        week(new Date(2026, 11, 28)),
        week(new Date(2026, 11, 21)),
      ];
      const zulrah = activitySeries(diffs, new Set([ActivityEnum.Zulrah]));

      expect(logTableRows(zulrah, { weekly: true }).map(row => row.cells[0])).toEqual([
        '11 Jan',
        '4 Jan – 10 Jan',
        '28 Dec – 3 Jan',
        '21 Dec – 27 Dec 2026',
      ]);
    });
  });
});
