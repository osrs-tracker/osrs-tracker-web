import { fromJagex, JagexHiscoreJson } from '@osrs-tracker/hiscores';
import { ActivityEnum, HiscoreEntry, SkillEnum } from '@osrs-tracker/models';
import { format } from 'date-fns';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THE_FRAKING, TOXSICK } from './testing/jagex-hiscores';
import { dailyGains, periodSummary, weeklyGains } from './player-summary';
import { trackedDay } from './tracked-day';

const HOUR = 60 * 60 * 1000;
/** The last daily check was an hour ago */
const checked = (daysAgo: number): Date => new Date(Date.now() - HOUR - daysAgo * 24 * HOUR);

const dayOf = ({ date }: HiscoreEntry): Date => trackedDay(date, 0);

/** An entry checked `daysAgo`, with `xp` overall XP, a Sailing level and boss kill counts (`null` is unranked) */
const entry = (xp: number, daysAgo = 0, sailing = 80, kills: Record<string, number | null> = {}): HiscoreEntry => ({
  date: checked(daysAgo),
  scrapingOffset: 0,
  skills: {
    [SkillEnum.Overall]: { xp, level: 2000, rank: 1 },
    [SkillEnum.Sailing]: { xp: 0, level: sailing, rank: 1 },
  },
  activities: Object.fromEntries(
    Object.entries(kills).map(([name, score]) => [name, score === null ? null : { score, rank: 1 }]),
  ),
});

const jagexEntry = (json: JagexHiscoreJson, daysAgo: number): HiscoreEntry => {
  const { skills, activities } = fromJagex(json);
  return { date: checked(daysAgo), scrapingOffset: 0, skills, activities };
};

describe('periodSummary', () => {
  // Newest first: 100 XP a day for the last two days, 50 a day before that
  const history = [entry(500, 0), entry(400, 1), entry(300, 2), entry(250, 3), entry(200, 4)];
  // the live hiscores, checked now
  const live = (xp: number): HiscoreEntry => ({ ...entry(xp), date: new Date() });

  it('sums the gains since the entry `days` back and compares them with the days before', () => {
    expect(periodSummary(history[0], history, 2)).toMatchObject({ xp: 200, previousXp: 100, since: undefined });
  });

  it("adds today's live gains to the same period", () => {
    expect(periodSummary(live(530), history, 2)).toMatchObject({ xp: 230, previousXp: 100, since: undefined });
  });

  it('leaves out the comparison when the history is shorter than two periods', () => {
    expect(periodSummary(history[0], history.slice(0, 4), 2)?.previousXp).toBeUndefined();
    // and sums what there is since the oldest entry when it's shorter than one
    expect(periodSummary(history[0], history.slice(0, 2), 7)).toMatchObject({ xp: 100, since: dayOf(history[1]) });
  });

  describe('with a gap in the history', () => {
    // nothing stored 2 to 5 days ago: the player was off the hiscores
    const gapped = [entry(500, 0), entry(400, 1), entry(100, 6), entry(50, 7), entry(0, 8)];

    it('counts days, not entries, and leaves out a comparison of unequal periods', () => {
      // the newest entry at least 2 days back is 6 days back
      expect(periodSummary(gapped[0], gapped, 2)).toMatchObject({
        xp: 400,
        previousXp: undefined,
        since: dayOf(gapped[2]),
      });
      expect(periodSummary(gapped[0], gapped, 7)).toMatchObject({ xp: 450, since: undefined });
      // the previous period would start in the gap
      expect(periodSummary(gapped[0], gapped, 1)).toMatchObject({ xp: 100, previousXp: undefined, since: undefined });
    });

    it('dates the gains across it by its first day and spans all its days', () => {
      expect(dailyGains(live(530), gapped).map(({ date, days }) => [date, days])).toEqual([
        [dayOf(gapped[0]), 1],
        [dayOf(gapped[1]), 1],
        [dayOf(gapped[2]), 5],
        [dayOf(gapped[3]), 1],
        [dayOf(gapped[4]), 1],
      ]);
    });

    it('counts the days since a stale newest entry towards the live gains', () => {
      const stale = gapped.slice(2);
      expect(dailyGains(live(530), stale)[0].days).toBe(7);
      expect(periodSummary(live(530), stale, 7)).toMatchObject({ xp: 480, since: undefined });
      expect(periodSummary(live(530), stale, 2)).toMatchObject({ xp: 430, since: dayOf(stale[0]) });
    });
  });

  it('lists the levels gained and the most killed boss, counting an unranked boss as 0 kills', () => {
    const current = entry(0, 0, 84, {
      [ActivityEnum.Zulrah]: 60,
      [ActivityEnum.Vorkath]: 8,
      [ActivityEnum.SoulWarsZeal]: 900,
    });
    const old = entry(0, 7, 82, {
      [ActivityEnum.Zulrah]: 7,
      [ActivityEnum.Vorkath]: null,
      [ActivityEnum.SoulWarsZeal]: 0,
    });

    expect(periodSummary(current, [old], 7)).toMatchObject({
      levels: [{ skill: SkillEnum.Sailing, from: 82, to: 84 }],
      bossKills: 61,
      mostKilled: { name: ActivityEnum.Zulrah, kills: 53 },
    });
  });

  describe('with real hiscores', () => {
    it('counts a newly trained skill from level 1 and an activity Jagex added later from 0', () => {
      const old = jagexEntry(TOXSICK, 7);
      // Jagex didn't list Doom of Mokhaiotl yet a week ago
      delete old.activities[ActivityEnum.DoomOfMokhaiotl];
      const current = jagexEntry(TOXSICK, 0);
      current.skills[SkillEnum.Overall] = { ...current.skills[SkillEnum.Overall]!, xp: 99_860_556 + 388 };
      current.skills[SkillEnum.Sailing] = { rank: null, level: 5, xp: 388 };
      current.activities[ActivityEnum.DoomOfMokhaiotl] = { rank: null, score: 3 };
      current.activities[ActivityEnum.Zulrah] = { rank: 349_000, score: 224 + 2 };

      expect(old.skills[SkillEnum.Sailing]).toBeNull();
      expect(periodSummary(current, [old], 7)).toEqual({
        xp: 388,
        previousXp: undefined,
        since: undefined,
        levels: [{ skill: SkillEnum.Sailing, from: 1, to: 5 }],
        bossKills: 5,
        mostKilled: { name: ActivityEnum.DoomOfMokhaiotl, kills: 3 },
      });
    });

    it('sums the gains of an active account', () => {
      const history = [jagexEntry(THE_FRAKING, 0), jagexEntry(THE_FRAKING, 1)];
      const today = history[0];
      today.skills[SkillEnum.Overall] = { ...today.skills[SkillEnum.Overall]!, xp: 334_599_439 + 20_000 };
      today.skills[SkillEnum.Prayer] = { rank: 269_000, level: 94, xp: 7_381_941 + 20_000 };
      today.activities[ActivityEnum.Vorkath] = { rank: 205_000, score: 500 + 4 };

      expect(periodSummary(today, history, 1)).toMatchObject({
        xp: 20_000,
        levels: [{ skill: SkillEnum.Prayer, from: 93, to: 94 }],
        bossKills: 4,
        mostKilled: { name: ActivityEnum.Vorkath, kills: 4 },
      });
      expect(dailyGains(today, history)[1].skills[SkillEnum.Prayer]).toEqual({ rank: -424, level: 1, xp: 20_000 });
    });
  });

  describe('over a long period', () => {
    // 100 XP a day; the stored checks at `daysAgo`
    const checks = (...daysAgo: number[]): HiscoreEntry[] => daysAgo.map(days => entry(100_000 - days * 100, days));
    const today = live(100_050);

    it('counts from the weekly check its first day falls in the week of', () => {
      expect(periodSummary(today, checks(0, 1, 177, 184, 191), 180)).toMatchObject({ xp: 18_450, since: undefined });
      expect(periodSummary(today, checks(0, 1, 172, 179, 186), 180)).toMatchObject({ xp: 18_650, since: undefined });
    });

    it('says since when with a week missing there, or a shorter history', () => {
      const missing = checks(0, 1, 179, 187);
      expect(periodSummary(today, missing, 180)?.since).toEqual(dayOf(missing[3]));
      const shorter = checks(0, 1, 120);
      expect(periodSummary(today, shorter, 180)?.since).toEqual(dayOf(shorter[2]));
    });

    it("doesn't compare, also when the checks fall right", () => {
      expect(periodSummary(today, checks(0, 180, 360), 180)).toMatchObject({ xp: 18_050, previousXp: undefined });
    });
  });

  it('has nothing to sum without a second entry', () => {
    const only = entry(500);
    expect(periodSummary(only, [only], 7)).toBeUndefined();
  });
});

describe('weeklyGains', () => {
  /** 2026-11-30 is a Monday; 100 XP a day */
  const at = (day: string, time = '00:00:20', scrapingOffset = 0): HiscoreEntry => {
    const date = new Date(`${day}T${time}Z`);
    const days = Math.floor((date.getTime() - Date.UTC(2026, 0, 1)) / (24 * HOUR));
    return { ...entry(days * 100), date, scrapingOffset };
  };
  const daily = ['12-02', '12-01', '11-30', '11-29', '11-28', '11-27', '11-26', '11-25'].map(day => at(`2026-${day}`));
  const weekly = [at('2026-11-23'), at('2026-11-16'), at('2026-11-09')];
  const read = (gains: ReturnType<typeof weeklyGains>): unknown[] =>
    gains.map(({ date, days, skills }) => [format(date, 'MM-dd'), days, skills[SkillEnum.Overall].xp]);

  it('counts daily and weekly checks from the oldest of each UTC week, without a jump between them', () => {
    // Wednesday the 25th is a daily check, but the week's Monday is only in the weekly ones
    expect(read(weeklyGains(at('2026-12-02', '15:00:00'), [...daily, ...weekly]))).toEqual([
      ['11-30', 3, 200],
      ['11-23', 7, 700],
      ['11-16', 7, 700],
      ['11-09', 7, 700],
    ]);
  });

  it('ends at the newest check when that stands in for the live hiscores', () => {
    const history = [...daily, ...weekly];
    expect(read(weeklyGains(history[0], history)).slice(0, 2)).toEqual([
      ['11-30', 2, 200],
      ['11-23', 7, 700],
    ]);
    // on a Monday, the newest check starts a week that has no gains yet
    expect(read(weeklyGains(history[2], history.slice(2)))[0]).toEqual(['11-23', 7, 700]);
  });

  describe.each(['America/Los_Angeles', 'Pacific/Auckland'])('in %s', timeZone => {
    afterEach(() => vi.unstubAllEnvs());

    it('dates the weeks as the day log does, at the tracking offset', () => {
      vi.stubEnv('TZ', timeZone);
      expect(read(weeklyGains(at('2026-12-02', '15:00:00'), [...daily, ...weekly]))[1]).toEqual(['11-23', 7, 700]);

      // 23:00 UTC starts the next date's day
      const history = ['2026-12-01', '2026-11-30', '2026-11-23'].map(day => at(day, '23:00:20', -1));
      expect(read(weeklyGains(history[0], history))).toEqual([
        ['12-01', 1, 100],
        ['11-24', 7, 700],
      ]);
    });
  });

  it('spans the weeks without a check', () => {
    const history = [at('2026-11-30'), at('2026-11-12')];
    expect(read(weeklyGains(at('2026-11-30', '15:00:00'), history))).toEqual([
      ['11-30', 1, 0],
      ['11-12', 18, 1_800],
    ]);
  });
});
