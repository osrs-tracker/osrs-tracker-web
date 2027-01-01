import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { fromJagex } from '@osrs-tracker/hiscores';
import { Player, PlayerStatus, PlayerType } from '@osrs-tracker/models';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GTAG_TOKEN } from '@app/common/analytics/gtag-token';
import { ALL_HISTORY, dayLabel, dayRange } from './period';
import PlayerDetail from './player-detail';
import { TOXSICK } from './testing/jagex-hiscores';
import { trackedDay } from './tracked-day';

@Component({ template: '' })
class ErrorPage {}

const URL = '/trackers/xp/ToxSick';

const player = (extra: Partial<Player> = {}): Player => ({
  username: 'ToxSick',
  combatLevel: 3,
  type: PlayerType.Normal,
  status: PlayerStatus.Default,
  diedAsHardcore: false,
  lastModified: new Date(),
  scrapingOffsets: [0],
  ...extra,
});

const entries = (count: number): object[] =>
  Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 9, 10 - i, 2)).toISOString(),
    scrapingOffset: 0,
    ...fromJagex(TOXSICK),
  }));

const mondayOf = (date: string): number => {
  const day = new Date(date);
  return day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
};

/** Lets resource values and effects land: a resource takes a response's value after a macrotask */
const settle = async (): Promise<void> => {
  TestBed.tick();
  await new Promise(resolve => setTimeout(resolve));
  TestBed.tick();
};

describe('PlayerDetail', () => {
  let httpTesting: HttpTestingController;
  let resolved: Player;

  const lookup = (): TestRequest =>
    httpTesting.expectOne(req => req.method === 'POST' && req.url === '/players/ToxSick/lookup');
  const firstPage = (): TestRequest =>
    httpTesting.expectOne(req => req.url === '/players/ToxSick/hiscores' && req.params.get('skip') === '0');
  const liveHiscores = (): TestRequest => httpTesting.expectOne(req => req.url.includes('/index_lite.json'));

  const open = async (player: Player, url: string = URL): Promise<PlayerDetail> => {
    resolved = player;
    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl(url, PlayerDetail);
    // the check the week before starts from, which only the stat tiles use
    httpTesting.match(req => req.params.get('skip') === '14');
    return page;
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideLocationMocks(),
        provideRouter(
          [
            { path: 'trackers/xp/:username', component: PlayerDetail, resolve: { player: () => resolved } },
            { path: 'error', component: ErrorPage },
          ],
          withComponentInputBinding(),
        ),
        { provide: GTAG_TOKEN, useValue: null },
      ],
    });
    TestBed.overrideTemplate(PlayerDetail, '');
    await TestBed.compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => localStorage.clear());

  describe('tracking the player', () => {
    it('shows the not-found state for a player who was never tracked (404)', async () => {
      const page = await open(player({ scrapingOffsets: [] }));
      lookup().flush(null, { status: 404, statusText: 'Not Found' });
      await settle();

      expect(page.playerDetail()).toBeNull();
    });

    it('shows the error page when the hiscores are down (503), keeping the URL', async () => {
      await open(player());
      lookup().flush(null, { status: 503, statusText: 'Service Unavailable' });
      await settle();

      expect(TestBed.inject(Router).url).toBe('/error');
      expect(TestBed.inject(Location).path()).toBe(URL);
    });

    it.each([500, 0])('keeps the resolved player after any other failure (%s)', async status => {
      const tracked = player();
      const page = await open(tracked);
      lookup().flush(null, { status, statusText: 'Error' });
      await settle();

      expect(page.playerDetail()).toBe(tracked);
      expect(TestBed.inject(Router).url).toBe(URL);
    });
  });

  // the stored type is from before the lookup, which is where the API finds a character moved to Hardcore Worlds
  it("fetches today's stats again from the Hardcore Worlds table when the lookup finds the player plays there", async () => {
    await open(player());
    await settle();
    expect(liveHiscores().request.url).toContain('/m=hiscore_oldschool/');

    lookup().flush(player({ type: PlayerType.HardcoreMain }));
    await settle();

    expect(liveHiscores().request.url).toContain('/m=hiscore_oldschool_hardcore_mains/');
  });

  describe('trackingState', () => {
    it('is untracked for a player without a history at the offset', async () => {
      const page = await open(player({ scrapingOffsets: [2] }));
      firstPage().flush(null);
      await settle();

      expect(page.trackingState()).toBe('untracked');
      expect(page.logNotice()?.label).toBe('Not tracked yet');
    });

    it('says tracking failed, and tries again', async () => {
      const page = await open(player({ scrapingOffsets: [2] }));
      firstPage().flush(null);
      lookup().flush(null, { status: 500, statusText: 'Error' });
      await settle();
      expect(page.trackingFailed()).toBe(true);
      expect(page.trackFailure()?.error).toMatchObject({ status: 500 });

      page.trackPlayer();
      expect(page.trackingFailed()).toBe(false);
      lookup().flush(player({ scrapingOffsets: [2, 0] }));
      await settle();
      expect(page.trackingFailed()).toBe(false);
      expect(page.trackingState()).not.toBe('untracked');
    });

    it('blames the hiscores, not the connection, when the API could not reach them', async () => {
      const page = await open(player({ scrapingOffsets: [2] }));
      firstPage().flush(null);
      lookup().flush(player({ scrapingOffsets: [2], refreshFailed: true }));
      await settle();

      expect(page.trackingFailed()).toBe(true);
      expect(page.trackFailure()?.hint).toContain('hiscores');
    });

    it('has started once tracking stores the first entry, and loads it', async () => {
      const page = await open(player({ scrapingOffsets: [2] }));
      firstPage().flush(null);
      await settle();
      const trackedSince = new Date(Date.UTC(2026, 9, 14, 12));
      lookup().flush(player({ scrapingOffsets: [2, 0], trackedSince }));
      await settle();
      firstPage().flush(entries(1));
      await settle();

      expect(page.trackingState()).toBe('started');
      expect(page.logNotice()).toMatchObject({ label: 'Tracking started', date: new Date(2026, 9, 14) });
    });

    it.each([
      ['tracked', player()],
      ['paused', player({ scrapingOffsets: [], pausedScrapingOffsets: [0] })],
    ])('is tracked for a %s player with a history', async (_, tracked) => {
      const page = await open(tracked);
      firstPage().flush(entries(8));
      await settle();

      expect(page.trackingState()).toBe('tracked');
      expect(page.logNotice()).toBeUndefined();
    });
  });

  describe('after a progress reset', () => {
    /** The history from `entries(8)`, with 10 times the Overall XP before the third newest check */
    const resetEntries = (): object[] =>
      entries(8).map((entry, i) => {
        if (i < 3) return entry;
        const { skills } = entry as { skills: Record<string, { xp: number }> };
        return { ...entry, skills: { ...skills, Overall: { ...skills['Overall'], xp: skills['Overall'].xp * 10 } } };
      });

    it('counts from the first check after it, and loads no older days', async () => {
      const page = await open(player());
      firstPage().flush(resetEntries());
      await settle();

      const resetAt = new Date(Date.UTC(2026, 9, 8, 2));
      expect(page.run()).toMatchObject({ resetAt });
      expect(page.run().entries).toHaveLength(3);
      expect(page.diffs()).toHaveLength(3);
      expect(page.summary()).toMatchObject({ xp: 0, since: new Date(2026, 9, 8) });
      expect(page.history.hasMore()).toBe(true);
      expect(page.hasMore()).toBe(false);
    });

    it('starts again when the live hiscores are below half the last check', async () => {
      const page = await open(player());
      firstPage().flush(entries(8));
      liveHiscores().flush({ ...TOXSICK, skills: TOXSICK.skills.map(skill => ({ ...skill, xp: 0 })) });
      await settle();

      expect(page.run().entries).toEqual([]);
      expect(page.diffs()).toEqual([]);
      expect(page.summary()).toBeUndefined();
      expect(page.chartState()).toBe('empty');
    });
  });

  describe('with a history of over 90 days', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const newest = new Date().setUTCHours(0, 0, 0, 0);
    const daysAgo = (days: number): string => new Date(newest - days * DAY).toISOString();
    /** `trackedSince` is a string at runtime */
    const since = (days: number): Date => daysAgo(days) as unknown as Date;
    const xpTimes = (factor: number, entry: object): object => {
      const { skills } = entry as { skills: Record<string, { xp: number }> };
      return { ...entry, skills: { ...skills, Overall: { ...skills['Overall'], xp: skills['Overall'].xp * factor } } };
    };
    const daily = entries(91).map((entry, i) => ({ ...entry, date: daysAgo(i) }));
    const weekly = Array.from({ length: 95 }, (_, i) => ({ ...daily[0], date: daysAgo(97 + i * 7) }));

    /** Opens the page and picks All; `weeks` is what the API has from before the daily entries */
    const openAll = async (trackedSince: Date, weeks: object[], extra?: Partial<Player>): Promise<PlayerDetail> => {
      const page = await open(player({ trackedSince, ...extra }));
      firstPage().flush(daily.slice(0, 8));
      await settle();
      page.playerView.setPeriod(ALL_HISTORY);
      await settle();
      httpTesting.expectOne(req => req.params.get('skip') === '8').flush(daily.slice(8));
      httpTesting.expectOne(req => req.params.get('resolution') === 'weekly').flush(weeks);
      await settle();
      return page;
    };

    it('shows it per week, back to its start', async () => {
      const page = await openAll(since(755), weekly);

      expect(page.playerView.periods()).toEqual([7, 30, 90, 180, 365, ALL_HISTORY]);
      expect(page.playerView.period()).toBe(ALL_HISTORY);
      expect(page.chartState()).toBe('ready');
      expect(page.periodDiffs()).toHaveLength(new Set([...daily, ...weekly].map(({ date }) => mondayOf(date))).size);
      expect(page.periodDiffs().at(-1)?.date).toEqual(trackedDay(new Date(daysAgo(755)), 0));
      // the day log and the milestones stay on the daily checks
      expect(page.run().entries).toHaveLength(91);
      expect(page.diffs()).toHaveLength(91);
    });

    it("starts at a reset among the weekly entries, and no longer offers what's before it", async () => {
      const page = await openAll(
        since(755),
        weekly.map((entry, i) => (i < 20 ? entry : xpTimes(10, entry))),
      );

      const resetAt = new Date(daysAgo(97 + 19 * 7));
      expect(page.longRun().resetAt).toEqual(resetAt);
      expect(page.playerView.periods()).toEqual([7, 30, 90, 180, 365]);
      expect(page.playerView.period()).toBe(365);
      expect(page.summary()).toMatchObject({ xp: 0, since: trackedDay(resetAt, 0) });
      expect(page.periodDiffs().at(-1)?.date).toEqual(trackedDay(resetAt, 0));
      expect(page.run().resetAt).toBeUndefined();
    });

    describe('of a player who left the hiscores', () => {
      const GONE: Partial<Player> = { scrapingOffsets: [], pausedScrapingOffsets: [0] };
      const nbsp = (day: string): string => day.replaceAll(' ', '\u00a0');
      const label = (days: number): string => dayLabel(trackedDay(new Date(daysAgo(days)), 0));

      it('dates it with the year, over every period', async () => {
        const page = await openAll(since(755), weekly, GONE);

        expect(label(755)).toMatch(/ \d{4}$/);
        expect(page.savedHistory().dates).toBe(`${nbsp(label(755))} to ${nbsp(label(0))}`);
        expect(page.savedDates()).toEqual({ newest: label(0), period: `${label(755)} to ${label(0)}` });
        expect(page.statTiles()?.[1].label).toBe('XP gained');

        page.playerView.setPeriod(365);
        await settle();
        expect(page.statTiles()?.[1]).toMatchObject({ label: 'XP in 12 months', sub: page.savedDates()?.period });
        // the first weekly check that's at least a year older than the newest one
        expect(page.savedDates()?.period).toBe(`${label(370)} to ${label(0)}`);
      });

      it('starts it at a reset among the weekly entries', async () => {
        const weeks = weekly.map((entry, i) => (i < 20 ? entry : xpTimes(10, entry)));
        const page = await openAll(since(755), weeks, GONE);

        expect(page.savedHistory().dates).toBe(
          dayRange(trackedDay(new Date(daysAgo(97 + 19 * 7)), 0), trackedDay(new Date(newest), 0))
            .map(nbsp)
            .join(' to '),
        );
      });
    });

    it('goes back to 90 days when the history turns out to be shorter', async () => {
      const page = await openAll(since(755), []);

      expect(page.playerView.periods()).toEqual([7, 30, 60, 90]);
      expect(page.playerView.period()).toBe(90);
    });

    it('offers the longer periods once the lookup says since when, keeping a valid pick', async () => {
      const page = await open(player({ trackedSince: null as unknown as Date }));
      firstPage().flush(daily.slice(0, 8));
      page.playerView.setPeriod(60);
      await settle();
      expect(page.playerView.period()).toBe(60);

      lookup().flush(player({ trackedSince: since(130) }));
      await settle();
      expect(page.playerView.periods()).toEqual([7, 30, 90, 180]);
      expect(page.playerView.period()).toBe(90);
    });
  });

  it('opens Compare from a link with picked days, and Days takes them out of the URL', async () => {
    const page = await open(player(), `${URL}?day=2026-10-10&vs=2026-10-06`);
    expect(page.logView()).toBe('compare');

    page.setLogView('days');
    expect(TestBed.inject(Location).path()).toBe(URL);
  });

  describe('when the hiscores no longer have the player', () => {
    const NOT_FOUND = { status: 404, statusText: 'Not Found' };

    // The saved dates add the year for a date outside the current one, and the fixtures are dated in 2026.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime('2026-10-12T12:00:00Z');
    });
    afterEach(() => vi.useRealTimers());

    const missingFor = (hours: number): Partial<Player> => ({
      hiscoreNotFoundSince: new Date(Date.now() - hours * 60 * 60 * 1000),
      trackedSince: new Date(Date.UTC(2026, 7, 8, 2)),
    });

    it('keeps the history of a player missing for two checks, and asks for no live hiscores', async () => {
      const page = await open(player(missingFor(26)));
      firstPage().flush(entries(8));
      lookup().flush(null, NOT_FOUND);
      await settle();

      expect(page.gone()).toBe(true);
      expect(page.playerDetail()).not.toBeNull();
      httpTesting.expectNone(req => req.url.includes('/index_lite.json'));
      expect(page.stale()).toBe(false);
      expect(page.history.todayLoading()).toBe(false);
      expect(page.savedHistory()).toEqual({ text: 'History', dates: '8\u00a0Aug to 10\u00a0Oct' });
      expect(page.goneText()).toContain('Last found on Sat 10 October.');
      expect(page.diffs().map(({ date }) => date.getDate())).toEqual([9, 8, 7, 6, 5, 4, 3]);
      expect(page.savedDates()).toEqual({ newest: '10 Oct', period: '3 Oct to 10 Oct' });
    });

    describe('west of UTC', () => {
      beforeEach(() => vi.stubEnv('TZ', 'America/Los_Angeles'));
      afterEach(() => vi.unstubAllEnvs());

      it("dates a gone player's checks as the day log does", async () => {
        const page = await open(player(missingFor(26)));
        firstPage().flush(entries(8));
        lookup().flush(null, NOT_FOUND);
        await settle();

        expect(page.savedHistory()).toEqual({ text: 'History', dates: '8\u00a0Aug to 10\u00a0Oct' });
        expect(page.goneText()).toContain('Last found on Sat 10 October.');
        expect(page.savedDates()).toEqual({ newest: '10 Oct', period: '3 Oct to 10 Oct' });
      });

      it('dates the stats of a player who missed one check the same', async () => {
        const page = await open(player(missingFor(2)));
        firstPage().flush(entries(8));
        lookup().flush(null, NOT_FOUND);
        await settle();

        expect(page.staleNotice()).toContain('their stats from Sat 10 Oct.');
      });
    });

    it('only says so on the line under the name after one missed check', async () => {
      const page = await open(player(missingFor(2)));
      firstPage().flush(entries(8));
      await settle();
      expect(page.stale()).toBe(false);

      lookup().flush(null, NOT_FOUND);
      await settle();
      expect(page.gone()).toBe(false);
      expect(page.missed()).toBe(true);
      expect(page.stale()).toBe(true);
      expect(page.staleNotice()).toBe(
        'ToxSick isn’t on the hiscores right now, so these are their stats from Sat 10 Oct.',
      );
    });

    // a lookup within a day of the last one doesn't ask the hiscores again, so it finds the player
    it('says so too when only the live hiscores answer without them', async () => {
      const page = await open(player());
      firstPage().flush(entries(8));
      liveHiscores().flush(null, NOT_FOUND);
      await settle();

      expect(page.missed()).toBe(true);
    });

    it('asks again on Try again, and is back to normal once they answer', async () => {
      const page = await open(player());
      firstPage().flush(entries(8));
      liveHiscores().flush(null, NOT_FOUND);
      lookup().flush(null, NOT_FOUND);
      await settle();

      page.reloadToday();
      await settle();
      liveHiscores().flush(TOXSICK);
      lookup().flush(player());
      await settle();
      expect(page.missed()).toBe(false);
      expect(page.stale()).toBe(false);
    });

    it('goes back to normal when the lookup finds a gone player again', async () => {
      const page = await open(player({ scrapingOffsets: [], pausedScrapingOffsets: [0] }));
      firstPage().flush(entries(8));
      await settle();
      expect(page.gone()).toBe(true);

      lookup().flush(player());
      await settle();
      expect(page.gone()).toBe(false);
      liveHiscores().flush(TOXSICK);
      await settle();
      expect(page.history.today()).toBeDefined();
      expect(page.savedDates()).toBeUndefined();
    });

    it('stays gone when the lookup could not reach the hiscores', async () => {
      const page = await open(player(missingFor(48)));
      firstPage().flush(entries(8));
      lookup().flush(player({ ...missingFor(48), refreshFailed: true }));
      await settle();

      expect(page.gone()).toBe(true);
      expect(page.stale()).toBe(false);
    });

    it('has no dates or stats when nothing was saved at the tracking time', async () => {
      const page = await open(player({ scrapingOffsets: [2], ...missingFor(48), trackedSince: null }));
      firstPage().flush(null);
      await settle();

      expect(page.nothingSaved()).toBe(true);
      expect(page.savedHistory()).toEqual({ text: 'No history saved at 00:00\u00a0UTC' });
      expect(page.goneText()).not.toContain('Last found');
    });
  });

  describe('when the live hiscores fail', () => {
    it('shows the last tracked stats as stale', async () => {
      const page = await open(player());
      firstPage().flush(entries(8));
      liveHiscores().flush(null, { status: 504, statusText: 'Gateway Timeout' });
      await settle();

      expect(page.stale()).toBe(true);
      expect(page.hiscoresFailed()).toBe(false);
    });

    // the newest check stands in for today, and its gains since itself aren't a day
    it('leaves today out of the gains', async () => {
      const page = await open(player());
      firstPage().flush(entries(8));
      await settle();
      expect(page.diffs()).toHaveLength(8);

      liveHiscores().flush(null, { status: 504, statusText: 'Gateway Timeout' });
      await settle();

      expect(page.diffs().map(({ date }) => date.getUTCDate())).toEqual([9, 8, 7, 6, 5, 4, 3]);
      expect(page.periodDiffs()).toHaveLength(7);
    });

    it('fails the hiscores without a history to stand in', async () => {
      const page = await open(player());
      firstPage().flush(null);
      liveHiscores().flush(null, { status: 504, statusText: 'Gateway Timeout' });
      await settle();

      expect(page.stale()).toBe(false);
      expect(page.hiscoresFailed()).toBe(true);
    });

    it.each([
      [false, player()],
      [true, player({ refreshFailed: true })],
    ])("is stale while they load only when the API's refresh failed too (%s)", async (stale, tracked) => {
      const page = await open(tracked);
      firstPage().flush(entries(8));
      await settle();

      expect(page.stale()).toBe(stale);
    });
  });
});
