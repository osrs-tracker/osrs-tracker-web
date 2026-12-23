import { isPlatformBrowser } from '@angular/common';
import { PLATFORM_ID, Signal, computed, effect, inject, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { HiscoreEntry } from '@osrs-tracker/models';
import { map } from 'rxjs';
import { JagexHiscoreTable, OsrsProxyRepo } from '@app/common/api/osrs-proxy-repo';
import { OsrsTrackerRepo } from '@app/common/api/osrs-tracker-repo';
import { isNotFound } from '@app/core/routing/resolver-error';
import { paging } from '@app/common/paging/paging';
import { isLong } from './period';

/** 8 entries: the last week and the check it starts from. Longer periods load up to 91. */
const DEFAULT_SIZE = 8;
const MORE_SIZE = 7;
/** The daily entries are kept for about 90 days, so 90 days and today is all there is; before that, one per week */
export const PERIOD_SIZE = 91;
/** The most the API returns at once */
const WEEKLY_SIZE = 100;

interface PageRequest {
  offset: number;
  size: number;
  skip: number;
}

/** The history as the page reads it; the resources stay inside, as their `value()` throws in the error state */
export interface PlayerHistory {
  /** The live hiscores, only fetched in the browser, for a player who's on them */
  readonly today: Signal<HiscoreEntry | undefined>;
  /** Also for a player who left the hiscores, whose newest entry stands in for today just the same */
  readonly todayFailed: Signal<boolean>;
  /** The hiscores answered, without this player */
  readonly todayNotFound: Signal<boolean>;
  readonly firstPageFailed: Signal<boolean>;
  readonly firstPageError: Signal<unknown>;
  readonly previousPeriodFailed: Signal<boolean>;
  /** Also true during SSR, which doesn't fetch the live hiscores, so hydration doesn't change the page */
  readonly todayLoading: Signal<boolean>;
  readonly loaded: Signal<boolean>;
  /** The stored daily entries loaded so far, newest first */
  readonly entries: Signal<HiscoreEntry[]>;
  /** `entries` and, when older, the check the period before starts from, so the stat tiles can compare the two */
  readonly comparedEntries: Signal<HiscoreEntry[]>;
  /**
   * The stored weekly entries from before `entries`, newest first. They load once a period over 90 days is picked, and
   * stay out of `entries`, as its next page is fetched from its length.
   */
  readonly weekly: Signal<HiscoreEntry[]>;
  /** `entries` and `weekly` are all there is */
  readonly allLoaded: Signal<boolean>;
  readonly hasMore: Signal<boolean>;
  /** The period's history is in (or there's no more, or it failed), so the chart is drawn once, complete */
  readonly periodLoaded: Signal<boolean>;
  /** The period's older days failed to load, so what's drawn covers fewer days than picked */
  readonly periodCutShort: Signal<boolean>;
  readonly milestonePeriodLoaded: Signal<boolean>;
  /**
   * `periodLoaded`, and the check the period before starts from is in (or failed), so the stat tiles are drawn once,
   * with their comparison. Only the tiles wait for it: it's the slowest request when the API is slow.
   */
  readonly comparedLoaded: Signal<boolean>;
  readonly current: Signal<HiscoreEntry | undefined>;
  readonly lastCheckedAt: Signal<Date | undefined>;

  readonly loadingMore: Signal<boolean>;
  readonly loadMoreFailed: Signal<boolean>;
  readonly loadMoreError: Signal<unknown>;
  loadMore(size?: number): void;
  /** Loads as much as the failed load asked for (a longer period asks for more than a week) */
  retryLoadMore(): void;
  /** Loads what `periodCutShort` misses */
  retryPeriod(): void;
  reloadToday(): void;
  reloadPreviousPeriod(): void;
  /** After tracking starts at the offset, which stores its first entry, or when the first page failed */
  reloadFirstPage(): void;
  retry(): void;
}

/** Call it in an injection context, like a resource. */
export function playerHistory(params: {
  username: string;
  offset: Signal<number>;
  /** The table with the player's live stats, `liveTable` */
  table: Signal<JagexHiscoreTable>;
  enabled: Signal<boolean>;
  /** Whether the live hiscores have the player: not when they left them */
  live: Signal<boolean>;
  period: Signal<number>;
  milestonePeriod: Signal<number>;
}): PlayerHistory {
  const { username, offset, table, enabled, live, period, milestonePeriod } = params;
  const osrsProxyRepo = inject(OsrsProxyRepo);
  const osrsTrackerRepo = inject(OsrsTrackerRepo);
  const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  // Like the first page, the pages after it belong to one offset, so another offset starts over. Each page keeps the
  // size it asked for: a shorter page is the end of the history.
  const more = paging({
    reset: offset,
    fetch: ({ offset, size, skip }: PageRequest) =>
      osrsTrackerRepo.getPlayerHiscores(username, offset, size, skip).pipe(map(entries => ({ entries, size }))),
  });
  const morePages = more.pages;
  const loadingMore = more.loading;
  const loadMoreFailed = computed(() => !!more.failed());

  const weeklyPages = paging({
    reset: offset,
    fetch: ({ offset, skip }: Omit<PageRequest, 'size'>) =>
      osrsTrackerRepo.getPlayerHiscores(username, offset, WEEKLY_SIZE, skip, 'weekly'),
  });

  const todayResource = rxResource({
    params: () => (isBrowser && enabled() && live() ? { username, offset: offset(), table: table() } : undefined),
    stream: ({ params }) => osrsProxyRepo.getPlayerHiscore(params.username, params.offset, params.table),
  });
  const firstPage = rxResource({
    params: () => (enabled() ? { username, offset: offset() } : undefined),
    stream: ({ params }) => osrsTrackerRepo.getPlayerHiscores(params.username, params.offset, DEFAULT_SIZE, 0),
  });
  // One entry instead of the period before's days: the page only needs its start, to compare the periods' XP. The
  // history ends at PERIOD_SIZE, so 60D and 90D have none (60D's period before would only be half covered).
  const previousPeriodStart = rxResource({
    params: () => {
      const skip = period() * 2;
      return enabled() && skip < PERIOD_SIZE ? { username, offset: offset(), skip } : undefined;
    },
    stream: ({ params }) =>
      osrsTrackerRepo.getPlayerHiscores(params.username, params.offset, 1, params.skip).pipe(map(page => page[0])),
  });

  // value() throws while a resource is in its error state, so read it through hasValue()
  const today = computed(() => (todayResource.hasValue() ? todayResource.value() : undefined));
  const loaded = computed(() => firstPage.hasValue());
  const entries = computed(() => [
    ...(firstPage.hasValue() ? (firstPage.value() ?? []) : []),
    ...morePages().flatMap(page => page.entries),
  ]);
  const hasMore = computed(() => {
    const lastMorePage = morePages().at(-1);
    if (lastMorePage) return lastMorePage.entries.length === lastMorePage.size;
    return firstPage.hasValue() && firstPage.value()?.length === DEFAULT_SIZE;
  });
  /** The entries a period needs: its days and the check they start from, as far as the history goes */
  const periodSize = (days: number): number => Math.min(days + 1, PERIOD_SIZE);
  const isLoaded = (days: number): boolean =>
    loaded() && (entries().length >= periodSize(days) || !hasMore() || loadMoreFailed());
  const weeklyFailed = computed(() => !!weeklyPages.failed());
  /** A shorter page is the last one */
  const weeklyEnded = computed(() => weeklyPages.pages().some(page => page.length < WEEKLY_SIZE));
  const dailyEnded = computed(() => loaded() && (entries().length >= PERIOD_SIZE || !hasMore()));
  const periodLoaded = computed(() => isLoaded(period()) && (!isLong(period()) || weeklyEnded() || weeklyFailed()));

  function loadMore(size: number = MORE_SIZE): void {
    more.load({ offset: offset(), size, skip: entries().length });
  }

  effect(() => {
    const needed = periodSize(Math.max(period(), milestonePeriod()));
    if (!loaded() || entries().length >= needed || !hasMore()) return;
    untracked(() => {
      if (!loadingMore()) loadMore(needed - entries().length);
    });
  });

  effect(() => {
    if (!isBrowser || !enabled() || !isLong(period()) || weeklyEnded() || weeklyFailed()) return;
    const request = { offset: offset(), skip: weeklyPages.pages().flat().length };
    untracked(() => {
      if (!weeklyPages.loading()) weeklyPages.load(request);
    });
  });

  return {
    today,
    todayFailed: computed(() => !live() || !!todayResource.error()),
    todayNotFound: computed(() => isNotFound(todayResource.error())),
    // not while Try again reloads it: error() keeps the failure until then
    firstPageFailed: computed(() => !!firstPage.error() && !firstPage.isLoading()),
    firstPageError: firstPage.error,
    previousPeriodFailed: computed(() => !!previousPeriodStart.error()),
    todayLoading: computed(
      () => live() && !todayResource.hasValue() && (!todayResource.error() || todayResource.isLoading()),
    ),
    loaded,
    entries,
    comparedEntries: computed(() => {
      const start = previousPeriodStart.hasValue() ? previousPeriodStart.value() : undefined;
      const oldest = entries().at(-1);
      return start && oldest && start.date < oldest.date ? [...entries(), start] : entries();
    }),
    weekly: computed(() => {
      // not after a part of the daily entries: the days between would read as one long gap
      if (!dailyEnded()) return [];
      const oldest = entries().at(-1);
      // around the API's nightly clean-up, a day can be in both
      return weeklyPages
        .pages()
        .flat()
        .filter(entry => !oldest || entry.date < oldest.date);
    }),
    allLoaded: computed(() => dailyEnded() && weeklyEnded()),
    hasMore,
    periodLoaded,
    periodCutShort: computed(
      () =>
        (entries().length < periodSize(period()) && hasMore() && loadMoreFailed()) ||
        (isLong(period()) && weeklyFailed()),
    ),
    milestonePeriodLoaded: computed(() => isLoaded(milestonePeriod())),
    comparedLoaded: computed(
      // not while it reloads after failing ('reloading'): the tiles stay, showing the failure until it's in
      () => periodLoaded() && previousPeriodStart.status() !== 'loading',
    ),
    current: computed(() => today() ?? entries()[0]),
    lastCheckedAt: computed(() => entries()[0]?.date),
    loadingMore,
    loadMoreFailed,
    loadMoreError: more.error,
    loadMore,
    // the size that failed, from the entries loaded now
    retryLoadMore: () => loadMore(more.failed()?.size),
    retryPeriod: () => {
      const failedDays = more.failed();
      const failedWeeks = weeklyPages.failed();
      if (failedDays) loadMore(failedDays.size);
      if (failedWeeks) weeklyPages.load(failedWeeks);
    },
    reloadToday: () => todayResource.reload(),
    reloadPreviousPeriod: () => previousPeriodStart.reload(),
    reloadFirstPage: () => {
      firstPage.reload();
      if (previousPeriodStart.error()) previousPeriodStart.reload();
    },
    retry: () => {
      todayResource.reload();
      if (firstPage.error()) firstPage.reload();
    },
  };
}
