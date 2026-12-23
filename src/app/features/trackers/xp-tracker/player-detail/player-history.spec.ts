import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { Injector, PLATFORM_ID, provideZonelessChangeDetection, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { OsrsProxyRepo } from '@app/common/api/osrs-proxy-repo';
import { playerHistory, PlayerHistory } from './player-history';
import { Period } from './period';

const entries = (count: number, offset: number): object[] =>
  Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 9, 10 - i)).toISOString(),
    scrapingOffset: offset,
    skills: {},
    activities: {},
  }));

/** Lets resource values and effects land: a resource takes a response's value after a macrotask */
const settle = async (): Promise<void> => {
  TestBed.tick();
  await new Promise(resolve => setTimeout(resolve));
  TestBed.tick();
};

describe('playerHistory', () => {
  let httpTesting: HttpTestingController;
  const offset = signal(0);
  const period = signal<Period>(7);
  const milestonePeriod = signal<Period>(7);
  let history: PlayerHistory;

  const page = (scrapingOffset: number, skip: number, limit?: number): TestRequest =>
    httpTesting.expectOne(
      req =>
        req.url === '/players/zezima/hiscores' &&
        req.params.get('scrapingOffset') === String(scrapingOffset) &&
        req.params.get('skip') === String(skip) &&
        (limit === undefined || req.params.get('limit') === String(limit)),
    );
  const previousWeekStart = (scrapingOffset: number): TestRequest => page(scrapingOffset, 14, 1);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        // the server: no live hiscores, only the stored history
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    offset.set(0);
    period.set(7);
    milestonePeriod.set(7);
    history = runInInjectionContext(TestBed.inject(Injector), () =>
      playerHistory({
        username: 'zezima',
        offset,
        table: signal('hiscore_oldschool'),
        enabled: signal(true),
        live: signal(true),
        period,
        milestonePeriod,
      }),
    );
    TestBed.tick();
  });

  // The pages after the first belong to the offset they were loaded for; mixed in, the days would be wrong
  it('starts over at another offset, ignoring a page still loading for the old one', async () => {
    page(0, 0, 8).flush(entries(8, 0));
    previousWeekStart(0).flush([]);
    await settle();
    history.loadMore();
    page(0, 8).flush(entries(7, 0));
    await settle();
    history.loadMore();
    const stillLoading = page(0, 15, 7);
    expect(history.entries()).toHaveLength(15);

    offset.set(2);
    await settle();
    page(2, 0).flush(entries(3, 2));
    previousWeekStart(2).flush([]);
    stillLoading.flush(entries(7, 0));
    await settle();

    expect(history.entries()).toHaveLength(3);
    expect(history.entries().every(entry => entry.scrapingOffset === 2)).toBe(true);
    expect(history.loadingMore()).toBe(false);
    expect(history.hasMore()).toBe(false);
    httpTesting.verify();
  });

  // Checking the offset value isn't enough: back at the first offset, its history has started over too
  it('ignores a page loading from before it went to another offset and back', async () => {
    page(0, 0).flush(entries(8, 0));
    previousWeekStart(0).flush([]);
    await settle();
    history.loadMore();
    const stillLoading = page(0, 8);

    offset.set(2);
    await settle();
    page(2, 0).flush(entries(3, 2));
    previousWeekStart(2).flush([]);
    offset.set(0);
    await settle();
    page(0, 0).flush(entries(8, 0));
    previousWeekStart(0).flush([]);
    stillLoading.flush(entries(7, 0));
    await settle();

    expect(history.entries()).toHaveLength(8);
    expect(history.loadingMore()).toBe(false);
    expect(history.hasMore()).toBe(true);
    httpTesting.verify();
  });

  // The first page holds a week, so the week before's comparison comes from its one starting check
  it('adds the check the week before starts from to the compared entries, once', async () => {
    page(0, 0, 8).flush(entries(8, 0));
    await settle();

    // the chart doesn't wait for it, the tiles do
    expect(history.periodLoaded()).toBe(true);
    expect(history.comparedLoaded()).toBe(false);
    previousWeekStart(0).flush(entries(15, 0).slice(14));
    await settle();

    expect(history.comparedLoaded()).toBe(true);
    expect(history.entries()).toHaveLength(8);
    expect(history.comparedEntries().map(entry => entry.date.getUTCDate())).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 26]);

    history.loadMore(7);
    page(0, 8).flush(entries(15, 0).slice(8));
    await settle();
    history.loadMore(7);
    page(0, 15).flush(entries(22, 0).slice(15));
    await settle();

    // loaded with the rest of the history now, so not twice
    expect(history.comparedEntries()).toHaveLength(22);
    httpTesting.verify();
  });

  it('reports a failed load of the check the week before starts from, and reloads it', async () => {
    page(0, 0, 8).flush(entries(8, 0));
    previousWeekStart(0).flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(history.periodLoaded()).toBe(true);
    expect(history.previousPeriodFailed()).toBe(true);
    expect(history.comparedEntries()).toHaveLength(8);

    history.reloadPreviousPeriod();
    TestBed.tick();
    expect(history.comparedLoaded()).toBe(true);
    previousWeekStart(0).flush(entries(15, 0).slice(14));
    await settle();

    expect(history.previousPeriodFailed()).toBe(false);
    expect(history.comparedEntries()).toHaveLength(9);
    httpTesting.verify();
  });

  // The history holds 90 days: 90D loads them all, and only 7D and 30D have a whole period before to compare with
  it('loads what a longer period needs, and the period before only where the history covers it', async () => {
    page(0, 0, 8).flush(entries(8, 0));
    previousWeekStart(0).flush([]);
    await settle();

    period.set(90);
    await settle();
    expect(history.periodLoaded()).toBe(false);
    page(0, 8, 83).flush(entries(91, 0).slice(8));
    await settle();
    expect(history.periodLoaded()).toBe(true);
    expect(history.entries()).toHaveLength(91);

    period.set(30);
    await settle();
    page(0, 60, 1).flush(entries(61, 0).slice(60));
    await settle();

    period.set(60);
    await settle();
    expect(history.periodLoaded()).toBe(true);
    httpTesting.verify();
  });

  // The chart draws what there is, so it must say that the rest is missing
  it('says when a longer period failed to load, until a retry has it', async () => {
    page(0, 0, 8).flush(entries(8, 0));
    previousWeekStart(0).flush([]);
    await settle();
    expect(history.periodCutShort()).toBe(false);

    period.set(90);
    await settle();
    page(0, 8, 83).flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(history.periodLoaded()).toBe(true);
    expect(history.periodCutShort()).toBe(true);

    history.retryLoadMore();
    expect(history.periodCutShort()).toBe(false);
    page(0, 8, 83).flush(entries(91, 0).slice(8));
    await settle();
    expect(history.periodCutShort()).toBe(false);
    expect(history.entries()).toHaveLength(91);
  });

  it('is loading, not failed, while Try again reloads the first page', async () => {
    page(0, 0, 8).flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(history.firstPageFailed()).toBe(true);

    history.reloadFirstPage();
    TestBed.tick();
    expect(history.firstPageFailed()).toBe(false);
  });

  // The milestones card has its own period: it loads more history, but the chart and the tiles stay on theirs
  it('loads what the milestones period needs without changing the chart’s period', async () => {
    page(0, 0, 8).flush(entries(8, 0));
    previousWeekStart(0).flush([]);
    await settle();

    milestonePeriod.set(30);
    await settle();
    expect(history.periodLoaded()).toBe(true);
    expect(history.milestonePeriodLoaded()).toBe(false);
    page(0, 8, 23).flush(entries(31, 0).slice(8));
    await settle();
    expect(history.milestonePeriodLoaded()).toBe(true);
    expect(history.entries()).toHaveLength(31);

    // a longer chart period loads only what the card hasn't, and the tiles compare the chart's period
    period.set(60);
    await settle();
    expect(history.periodLoaded()).toBe(false);
    expect(history.milestonePeriodLoaded()).toBe(true);
    page(0, 31, 30).flush(entries(61, 0).slice(31));
    await settle();
    expect(history.periodLoaded()).toBe(true);

    period.set(7);
    milestonePeriod.set(90);
    await settle();
    previousWeekStart(0).flush([]);
    expect(history.periodLoaded()).toBe(true);
    expect(history.milestonePeriodLoaded()).toBe(false);
    page(0, 61, 30).flush(entries(91, 0).slice(61));
    await settle();
    expect(history.milestonePeriodLoaded()).toBe(true);
    httpTesting.verify();
  });
});

describe('playerHistory in the browser', () => {
  // Try again on a failed check must show it's loading again: the resource keeps the failure while it reloads
  it('reports today as loading while it reloads after failing', async () => {
    const retried = new Subject<never>();
    let calls = 0;
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: OsrsProxyRepo,
          useValue: { getPlayerHiscore: () => (calls++ ? retried : throwError(() => new Error('down'))) },
        },
      ],
    });
    const history = runInInjectionContext(TestBed.inject(Injector), () =>
      playerHistory({
        username: 'zezima',
        offset: signal(0),
        table: signal('hiscore_oldschool'),
        enabled: signal(true),
        live: signal(true),
        period: signal<Period>(7),
        milestonePeriod: signal<Period>(7),
      }),
    );
    await settle();
    expect(history.todayFailed()).toBe(true);
    expect(history.todayLoading()).toBe(false);

    history.reloadToday();
    await settle();
    expect(history.todayLoading()).toBe(true);

    retried.error(new Error('still down'));
    await settle();
    expect(history.todayFailed()).toBe(true);
    expect(history.todayLoading()).toBe(false);
  });
});

describe('playerHistory over 90 days', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const NEWEST = Date.UTC(2026, 11, 21);
  const offset = signal(0);
  const period = signal<Period>(7);
  let httpTesting: HttpTestingController;
  let history: PlayerHistory;

  const checks = (count: number, start: number, step: number): object[] =>
    Array.from({ length: count }, (_, i) => ({
      date: new Date(NEWEST - (start + i * step) * DAY).toISOString(),
      scrapingOffset: 0,
      skills: {},
      activities: {},
    }));
  const daily = checks(91, 0, 1);
  const weekly = (count: number, start = 91): object[] => checks(count, start, 7);

  const weeklyPage = (skip: number, scrapingOffset = 0): TestRequest =>
    httpTesting.expectOne(
      ({ params }) =>
        params.get('resolution') === 'weekly' &&
        params.get('limit') === '100' &&
        params.get('skip') === String(skip) &&
        params.get('scrapingOffset') === String(scrapingOffset),
    );
  const dailyPage = (skip: number): TestRequest =>
    httpTesting.expectOne(({ params }) => !params.has('resolution') && params.get('skip') === String(skip));

  const start = (platform: 'browser' | 'server' = 'browser'): void => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: platform },
        { provide: OsrsProxyRepo, useValue: { getPlayerHiscore: () => NEVER } },
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    offset.set(0);
    period.set(7);
    history = runInInjectionContext(TestBed.inject(Injector), () =>
      playerHistory({
        username: 'zezima',
        offset,
        table: signal('hiscore_oldschool'),
        enabled: signal(true),
        live: signal(true),
        period,
        milestonePeriod: signal<Period>(7),
      }),
    );
    TestBed.tick();
  };
  const loadFirstPage = async (): Promise<void> => {
    dailyPage(0).flush(daily.slice(0, 8));
    dailyPage(14).flush([]);
    await settle();
  };
  const settleAfter = async (request: TestRequest, body: object[]): Promise<void> => {
    request.flush(body);
    await settle();
  };

  it('asks for the weekly entries once a longer period is picked, apart from the daily ones', async () => {
    start();
    await loadFirstPage();
    period.set(90);
    await settle();
    await settleAfter(dailyPage(8), daily.slice(8));
    httpTesting.verify();

    period.set(180);
    await settle();
    expect(history.periodLoaded()).toBe(false);
    await settleAfter(weeklyPage(0), weekly(6));
    expect(history.periodLoaded()).toBe(true);
    expect(history.weekly()).toHaveLength(6);
    // the next page of days is fetched from its length
    expect(history.entries()).toHaveLength(91);

    period.set(365);
    await settle();
    httpTesting.verify();
  });

  it("doesn't ask for them on the server", async () => {
    start('server');
    await loadFirstPage();
    period.set(180);
    await settle();
    dailyPage(8);
    httpTesting.verify();
  });

  it('leaves out the weekly entries that the daily ones still have', async () => {
    start();
    await loadFirstPage();
    period.set(180);
    await settle();
    // the oldest daily entry is 90 days old
    weeklyPage(0).flush([...checks(1, 88, 1), ...checks(1, 90, 1), ...weekly(3, 97)]);
    await settleAfter(dailyPage(8), daily.slice(8));

    expect(history.weekly().map(({ date }) => (NEWEST - date.getTime()) / DAY)).toEqual([97, 104, 111]);
  });

  it('loads every page of a history of over 100 weeks', async () => {
    start();
    await loadFirstPage();
    period.set(3650);
    await settle();
    dailyPage(8).flush(daily.slice(8));
    await settleAfter(weeklyPage(0), weekly(100));
    expect(history.periodLoaded()).toBe(false);
    await settleAfter(weeklyPage(100), weekly(8, 91 + 700));

    expect(history.periodLoaded()).toBe(true);
    expect(history.weekly()).toHaveLength(108);
    httpTesting.verify();
  });

  it('says when the weekly entries failed to load, until a retry has them', async () => {
    start();
    await loadFirstPage();
    period.set(180);
    await settle();
    dailyPage(8).flush(daily.slice(8));
    weeklyPage(0).flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(history.periodLoaded()).toBe(true);
    expect(history.periodCutShort()).toBe(true);
    expect(history.loadMoreFailed()).toBe(false);
    httpTesting.verify();

    // 90 days don't need them
    period.set(90);
    expect(history.periodCutShort()).toBe(false);
    period.set(180);

    history.retryPeriod();
    expect(history.periodLoaded()).toBe(false);
    await settleAfter(weeklyPage(0), weekly(6));
    expect(history.periodCutShort()).toBe(false);
    expect(history.weekly()).toHaveLength(6);
    httpTesting.verify();
  });

  it('retries the days and the weeks when both failed, showing no weeks without the days between', async () => {
    start();
    await loadFirstPage();
    period.set(180);
    await settle();
    dailyPage(8).flush(null, { status: 500, statusText: 'Server Error' });
    await settleAfter(weeklyPage(0), weekly(6));
    expect(history.periodCutShort()).toBe(true);
    expect(history.weekly()).toEqual([]);

    history.retryPeriod();
    await settleAfter(dailyPage(8), daily.slice(8));
    expect(history.periodCutShort()).toBe(false);
    expect(history.weekly()).toHaveLength(6);
    httpTesting.verify();
  });

  it('starts over at another offset', async () => {
    start();
    await loadFirstPage();
    period.set(180);
    await settle();
    dailyPage(8).flush(daily.slice(8));
    await settleAfter(weeklyPage(0), weekly(6));

    offset.set(2);
    await settle();
    await settleAfter(dailyPage(0), daily.slice(0, 3));
    await settleAfter(weeklyPage(0, 2), []);
    expect(history.weekly()).toEqual([]);
    expect(history.allLoaded()).toBe(true);
    httpTesting.verify();
  });
});
