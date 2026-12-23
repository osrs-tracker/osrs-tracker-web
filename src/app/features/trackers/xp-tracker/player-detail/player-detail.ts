import { isPlatformBrowser, Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DOCUMENT,
  DestroyRef,
  Injector,
  OnInit,
  PLATFORM_ID,
  RESPONSE_INIT,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { overallOf, Player } from '@osrs-tracker/models';
import { differenceInDays, format, isSameDay } from 'date-fns';
import { EMPTY, catchError } from 'rxjs';
import { LoadError } from '@app/common/ui/loading/load-error';
import { Segmented, SegmentedOption } from '@app/common/ui/controls/segmented';
import { StatTile } from '@app/common/ui/cards/stat-tile';
import { StatusPanel } from '@app/common/ui/page/status-panel';
import { localIcons } from '@app/common/icon/local-icons.generated';
import { LOCAL_ICONS } from '@app/common/icon/local-icons-token';
import { capitalise, rankLabel } from '@app/common/format/player-labels';
import { timeAgo } from '@app/common/format/time-ago-pipe';
import { liveTable, OsrsProxyRepo } from '@app/common/api/osrs-proxy-repo';
import { OsrsTrackerRepo } from '@app/common/api/osrs-tracker-repo';
import { announceChanges, Announcer } from '@app/common/a11y/announcer';
import { focusFromScript } from '@app/common/a11y/focus-from-script';
import { AnalyticsService } from '@app/common/analytics/analytics-service';
import { isHumanVisitor } from '@app/core/platform/human-visitor';
import { isNotFound, resolverErrorHandler } from '@app/core/routing/resolver-error';
import { MINIGAME_ROWS, UNCHARTED_MINIGAMES } from './activity-categories';
import { XpTrackerStore } from '../xp-tracker-store';
import { ModeRanks } from './hiscores/mode-ranks';
import { MilestonesCard } from './milestones/milestones-card';
import { SkillsCard } from './hiscores/skills-card';
import { PlayerChart } from './charts/player-chart';
import { CompareDays } from './compare/compare-days';
import { DAY_PARAM, readComparePicks, writeComparePicks } from './compare/compare-url';
import { GoneNotice } from './gone-notice';
import { PlayerHeader, SavedHistory } from './player-header';
import { playerHistory } from './player-history';
import { isGone, isStored } from './player-presence';
import { LogNotice, PlayerLogs } from './player-logs';
import { failedStatTilesFor, SavedDates, statTilesFor } from './stat-tiles';
import { dailyGains, periodStart, periodSummary, totalGains, weeklyGains } from './player-summary';
import { dayLabel, dayRange, isLong } from './period';
import { trackedDay } from './tracked-day';
import { progressRun } from './progress-run';
import { PlayerView } from './player-view';
import { LucideArrowLeft } from '@lucide/angular';

type LogView = 'days' | 'compare';

const LOG_VIEWS: SegmentedOption<LogView>[] = [
  { value: 'days', label: 'Days' },
  { value: 'compare', label: 'Compare' },
];

@Component({
  selector: 'player-detail',
  templateUrl: './player-detail.html',
  imports: [
    CompareDays,
    GoneNotice,
    LoadError,
    MilestonesCard,
    PlayerChart,
    PlayerHeader,
    PlayerLogs,
    RouterLink,
    Segmented,
    SkillsCard,
    StatTile,
    StatusPanel,
    LucideArrowLeft,
  ],
  providers: [
    PlayerView,
    ModeRanks,
    // every skill and activity icon is shown here, so they come with this chunk instead of ~100 separate requests
    { provide: LOCAL_ICONS, useValue: localIcons },
  ],
})
export default class PlayerDetail implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly osrsTrackerRepo = inject(OsrsTrackerRepo);
  private readonly osrsProxyRepo = inject(OsrsProxyRepo);
  private readonly document = inject(DOCUMENT);
  private readonly analyticsService = inject(AnalyticsService);
  private readonly xpTrackerStore = inject(XpTrackerStore);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly isHumanVisitor = isHumanVisitor();
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly announcer = inject(Announcer);
  private readonly injector = inject(Injector);
  readonly playerView = inject(PlayerView);

  private readonly route = inject(ActivatedRoute);
  readonly username: string = this.route.snapshot.params['username'];
  private readonly location = inject(Location);

  readonly logViews: SegmentedOption<LogView>[] = LOG_VIEWS;
  readonly logView = signal<LogView>(this.route.snapshot.queryParamMap.has(DAY_PARAM) ? 'compare' : 'days');
  /** Once opened, the comparison stays (hidden on Days), so going back to it keeps the picks and loads nothing again */
  readonly compareOpened = signal(this.logView() === 'compare');
  readonly comparing = computed(() => this.logView() === 'compare' && this.run().entries.length > 1);
  readonly #pageErrorHandler = resolverErrorHandler('/trackers/xp/' + this.username);

  readonly player = input.required<Player | null>();
  readonly playerDetail = linkedSignal(() => this.player());

  readonly scrapingOffset = this.xpTrackerStore.scrapingOffset;
  readonly trackedAt = computed(() => `${String((this.scrapingOffset() + 24) % 24).padStart(2, '0')}:00\u00a0UTC`);

  // playerDetail: a lookup can find the player has moved to Hardcore Worlds, and only a change of table refetches
  private readonly hiscoreTable = computed(() => liveTable(this.playerDetail()?.type));
  private readonly rankLabel = computed(() => rankLabel(this.playerDetail()?.type));

  /** Decided from the stored player alone, so the server renders it: nothing moves when the lookup answers */
  readonly gone = computed(() => {
    const player = this.playerDetail();
    return !!player && isGone(player);
  });
  private readonly live = computed(() => !this.gone());
  private readonly lookupNotFound = signal(false);

  readonly history = playerHistory({
    username: this.username,
    offset: this.scrapingOffset,
    table: this.hiscoreTable,
    // the resolved player, not playerDetail: trackPlayer replacing it mustn't restart the requests
    enabled: computed(() => !!this.player()),
    live: this.live,
    period: this.playerView.period,
    milestonePeriod: this.playerView.milestonePeriod,
  });

  /** The gains count from the newest progress reset in the loaded history, so a reset reads as a new start */
  readonly run = computed(() => progressRun(this.history.entries(), this.history.today()));
  /** `run` on through the weekly entries, once they're loaded: they can hold an earlier reset */
  readonly longRun = computed(() =>
    progressRun([...this.history.entries(), ...this.history.weekly()], this.history.today()),
  );
  /** The day log, Compare and Milestones stay on `run` */
  private readonly periodRun = computed(() => (isLong(this.playerView.period()) ? this.longRun() : this.run()));
  /** How far back the history goes: until a longer period has loaded it, the API's word for it */
  private readonly historyDays = computed(() => {
    const { entries, resetAt } = this.longRun();
    const oldest = this.history.allLoaded() ? entries.at(-1)?.date : this.playerDetail()?.trackedSince;
    const since = resetAt ?? oldest;
    const until = this.history.current()?.date ?? new Date();
    // trackedSince is a string at runtime
    return since ? differenceInDays(until, new Date(since)) : 0;
  });
  /** The history before the reset is no part of this run: the older pages can't add to it */
  readonly hasMore = computed(() => this.history.hasMore() && !this.run().resetAt);

  /** Set by "Load more days" until they're in */
  private daysAdded?: { before: number; dayLog: HTMLElement };

  private readonly retried = signal(false);
  // only after Try again: the first load, and SSR (which never asks the hiscores), aren't a retry
  readonly retrying = computed(() => this.retried() && this.history.todayLoading());
  /** The hiscores answered without a stored player, who isn't gone yet: they miss one now and then */
  readonly missed = computed(() => {
    const player = this.playerDetail();
    if (!player || !isStored(player) || this.gone() || this.history.today()) return false;
    return this.lookupNotFound() || this.history.todayNotFound();
  });
  readonly stale = computed(
    () =>
      this.missed() ||
      (!this.gone() &&
        !this.history.today() &&
        !!this.history.entries().length &&
        (this.history.todayFailed() || !!this.playerDetail()?.refreshFailed)),
  );
  readonly staleNotice = computed(() => {
    const name = capitalise(this.playerDetail()?.username ?? '');
    const checkedAt = this.history.lastCheckedAt();
    if (!this.missed())
      return `The hiscores aren’t responding, so these are ${name}’s stats from ${timeAgo(checkedAt)}.`;
    const stats = checkedAt ? `, so these are their stats from ${format(this.dayOf(checkedAt), 'EEE d MMM')}` : '';
    return `${name} isn’t on the hiscores right now${stats}.`;
  });

  readonly goneText = computed(() => {
    const checkedAt = this.history.lastCheckedAt();
    const lastFound = checkedAt ? `Last found on ${format(this.dayOf(checkedAt), 'EEE d MMMM')}. ` : '';
    return `${lastFound}They may have changed their name, been banned or dropped out of the rankings.`;
  });
  /** The visitor's tracking time has no entries, and the hiscores have nothing to show in their place */
  readonly nothingSaved = computed(
    () => (this.gone() || this.missed()) && this.history.loaded() && !this.history.entries().length,
  );
  readonly savedHistory = computed<SavedHistory>(() => {
    if (!this.history.loaded()) return { text: '' };
    const last = this.history.lastCheckedAt();
    if (!last) return { text: `No history saved at ${this.trackedAt()}` };
    const newest = this.dayOf(last);
    // unknown on another tracking time than the resolver's: only a lookup that finds the player returns it
    const first = this.longRun().resetAt ?? this.playerDetail()?.trackedSince;
    if (!first) return { text: `History until ${unbroken(dayLabel(newest))}` };
    const oldest = this.dayOf(first);
    if (isSameDay(oldest, newest)) return { text: `History from ${unbroken(dayLabel(newest))}` };
    return { text: 'History', dates: dayRange(oldest, newest).map(unbroken).join(' to ') };
  });
  /** Without live hiscores the newest tracked entry stands in, so this only fails when there's none either */
  readonly hiscoresFailed = computed(
    () =>
      !this.history.current() &&
      this.history.todayFailed() &&
      !this.history.todayLoading() &&
      (this.history.loaded() || this.history.firstPageFailed()),
  );

  /** `hint` for an answer without an error: the API couldn't reach the hiscores */
  readonly trackFailure = signal<{ error?: unknown; hint?: string } | undefined>(undefined);
  /** Tracking starts with the visit, so when that fails nothing else would say so: the player looks not tracked yet */
  readonly trackingFailed = computed(() => !!this.trackFailure() && this.trackingState() === 'untracked');
  readonly trackingState = computed(() => {
    const player = this.playerDetail();
    if (!player || !isTrackedFor(player, this.scrapingOffset())) return 'untracked';
    return this.history.loaded() && this.history.entries().length <= 1 ? 'started' : 'tracked';
  });

  private readonly allDiffs = computed(() => {
    const current = this.history.current();
    return current ? dailyGains(current, this.run().entries) : [];
  });
  /**
   * Once the live hiscores failed, the newest check stands in for today: its gains since itself are no day. While Try
   * again loads them the first diff is back, as the day log shows today loading in its place.
   */
  readonly diffs = computed(() =>
    this.history.todayLoading() ? this.allDiffs() : this.allDiffs().slice(this.#skipped()),
  );
  readonly #skipped = computed(() => (this.history.today() || !this.history.todayFailed() ? 0 : 1));
  readonly periodDiffs = computed(() => {
    const current = this.history.current();
    const entries = this.periodRun().entries;
    if (!current || !entries.length) return [];
    const { index } = periodStart(current, entries, this.playerView.period());
    if (isLong(this.playerView.period())) return weeklyGains(current, entries.slice(0, index + 1));
    return this.allDiffs().slice(this.#skipped(), index + 1);
  });
  readonly chartState = computed(() => {
    if (!this.history.periodLoaded()) return 'loading';
    return this.periodRun().entries.length > 1 ? 'ready' : 'empty';
  });

  readonly emptyChartText = computed(() => {
    const name = capitalise(this.username);
    if (this.gone()) return `Only one check of ${name} was saved, which leaves no gains to show.`;
    if (this.trackingFailed()) return `${name} isn’t tracked at ${this.trackedAt()}, as tracking couldn’t start.`;
    return this.trackingState() === 'untracked'
      ? `${name} isn’t tracked at ${this.trackedAt()} yet. Once they’re looked up, this chart shows what they gain each day.`
      : `${name}’s stats were saved. After the next check at ${this.trackedAt()}, this chart shows what they gain each day.`;
  });

  readonly logNotice = computed<LogNotice | undefined>(() => {
    if (this.gone()) return undefined;
    switch (this.trackingState()) {
      case 'started':
        return {
          // the one entry is the start, until the lookup returns trackedSince for another offset than the resolver's
          date: this.dayOf(this.playerDetail()?.trackedSince ?? this.history.entries()[0]?.date ?? new Date()),
          label: 'Tracking started',
          text: 'First entry saved. Each daily check adds a day here.',
          howItWorks: true,
        };
      case 'untracked':
        return {
          date: this.dayOf(new Date()),
          label: 'Not tracked yet',
          text: `Each daily check at ${this.trackedAt()} adds a day here once they're looked up.`,
        };
      default:
        return undefined;
    }
  });

  readonly summary = computed(() => {
    const current = this.history.current();
    if (!current) return undefined;
    const compared = isLong(this.playerView.period())
      ? this.longRun().entries
      : progressRun(this.history.comparedEntries(), this.history.today()).entries;
    return periodSummary(current, compared, this.playerView.period());
  });

  /** Set for a gone player, whose last days aren't the last days */
  readonly savedDates = computed<SavedDates | undefined>(() => {
    const newest = this.history.lastCheckedAt();
    const oldest = this.periodDiffs().at(-1)?.date;
    if (!this.gone() || !newest) return undefined;
    const to = this.dayOf(newest);
    return { newest: dayLabel(to), period: oldest ? dayRange(oldest, to).join(' to ') : '' };
  });

  readonly skillGains = computed(() => totalGains(this.periodDiffs(), 'skills'));
  readonly activityGains = computed(() => totalGains(this.periodDiffs(), 'activities'));
  readonly chartedMinigame = computed(
    () =>
      this.playerView.minigame() ??
      MINIGAME_ROWS.flat().find(name => !(name in UNCHARTED_MINIGAMES) && this.activityGains().has(name)),
  );

  readonly overall = computed(() => {
    const current = this.history.current();
    return current && overallOf(current);
  });
  readonly statTiles = computed(() => {
    const overall = this.overall();
    // the total level still shows, once the live hiscores are in or failed
    if (this.history.firstPageFailed() && !this.history.todayLoading()) {
      return failedStatTilesFor(overall, this.playerView.period(), this.rankLabel());
    }
    if (!overall || !this.history.comparedLoaded()) return undefined;
    return statTilesFor(
      overall,
      this.summary(),
      this.playerView.period(),
      this.history.previousPeriodFailed(),
      this.rankLabel(),
      this.savedDates(),
    );
  });

  constructor() {
    // The notice appears after the page loaded, when today's hiscores fail: a status region added with it isn't read
    // Try again changes only its own text, so its start and outcome are announced here too
    let wasGone = false;
    announceChanges(() => {
      if (this.gone()) {
        wasGone = true;
        return `No longer on the hiscores. ${this.goneText()}`;
      }
      if (this.stale()) {
        wasGone = false; // so Try again's outcome is read, not that they're back
        return this.retrying() ? 'Checking the hiscores…' : this.staleNotice();
      }
      if (wasGone) return `${capitalise(this.username)} is on the hiscores again.`;
      return this.retried() ? 'The hiscores responded: these are today’s stats.' : null;
    });
    this.playerView.connect(this.historyDays);
    inject(ModeRanks).connect({
      username: this.username,
      player: this.playerDetail,
      hiscore: this.history.current,
      live: this.live,
    });

    effect(() => {
      const added = this.daysAdded;
      if (this.history.loadingMore() || !added) return;
      this.daysAdded = undefined;
      const days = untracked(this.history.entries).length - added.before;
      // a failed load shows an alert, which is read by itself
      if (days > 0) this.announcer.announce(`${days} more ${days === 1 ? 'day' : 'days'} loaded.`);
      // the button goes with the last day, or when loading failed: the log keeps the focus it had
      afterNextRender(
        () => {
          if (this.document.activeElement === this.document.body) added.dayLog.focus({ preventScroll: true });
        },
        { injector: this.injector },
      );
    });

    // Only during SSR: the page is a 404 when there's no such player
    effect(() => {
      if (this.responseInit && !this.playerDetail()) this.responseInit.status = 404;
    });

    // Only in the browser, where AnalyticsService sends: also when tracking finds the player no longer exists
    effect(() => {
      if (!this.playerDetail()) {
        this.analyticsService.trackEvent('player_not_found', { username: this.username.toLowerCase() });
      }
    });

    // Only skills with gains can be picked, so a shorter period drops the picks that gained nothing in it
    effect(() => {
      const gains = this.skillGains();
      untracked(() => this.playerView.keepSkills(gains));
    });
  }

  /** As the day log dates it */
  private dayOf(check: Date | string): Date {
    return trackedDay(new Date(check), this.scrapingOffset());
  }

  ngOnInit(): void {
    if (!this.player()) return;
    if (this.isBrowser) this.xpTrackerStore.pushRecentPlayer(this.player()!.username);
    else if (!this.gone()) this.preloadLiveHiscores();
    if (this.isHumanVisitor) this.trackPlayer();
  }

  search(username: string): void {
    this.analyticsService.trackSearch('player', username);
    void this.router.navigate(['/trackers/xp', username]);
  }

  loadMoreDays(dayLog: HTMLElement): void {
    if (this.history.loadingMore()) return;
    this.daysAdded = { before: this.history.entries().length, dayLog };
    this.history.loadMore();
    this.analyticsService.trackEvent('load_more_days');
  }

  /** Back to Days takes the picked days out of the URL, so a reload or a copied link shows the days */
  setLogView(view: LogView): void {
    this.logView.set(view);
    this.analyticsService.trackOption('log_view', view);
    if (view === 'compare') this.compareOpened.set(true);
    if (view === 'days' && readComparePicks(this.router, this.location).day !== undefined) {
      writeComparePicks(this.router, this.route, this.location, null);
    }
  }

  reloadToday(): void {
    if (this.retrying()) return;
    this.retried.set(true);
    this.history.reloadToday();
    // a lookup that finds them ends the API's count of missed checks
    if (this.missed() && this.isHumanVisitor) this.trackPlayer();
    this.analyticsService.trackEvent('retry', { error_source: 'player-stale' });
  }

  /**
   * During SSR: the browser starts the live hiscores request while it reads the page, instead of once the app has loaded,
   * and the app's request then gets that response. The server itself still never calls Jagex (`docs/decisions.md`).
   */
  private preloadLiveHiscores(): void {
    const link = this.document.createElement('link');
    link.setAttribute('rel', 'preload');
    link.setAttribute('as', 'fetch');
    // like the app's request (no credentials), or the browser doesn't use it and fetches again
    link.setAttribute('crossorigin', '');
    link.setAttribute('href', this.osrsProxyRepo.hiscoreTableUrl(this.username, this.hiscoreTable()));
    this.document.head.appendChild(link);
  }

  /** The notice's search box goes with the notice when the player is back: the name takes the focus it had */
  private updatePlayer(player: Player): void {
    const focusInNotice = !!this.document.activeElement?.closest('gone-notice');
    this.playerDetail.set(player);
    if (!focusInNotice || this.gone()) return;
    afterNextRender(() => focusFromScript(this.document.querySelector('h1')!, { preventScroll: true }), {
      injector: this.injector,
    });
  }

  trackPlayer(): void {
    const offset = this.scrapingOffset();
    this.trackFailure.set(undefined);

    this.osrsTrackerRepo
      .trackPlayer(this.username, offset)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        catchError((err: unknown) => {
          // like the GET: not found shows the not-found state, unless there's a history to keep on the page; the hiscores
          // being down shows the error page (the handler rethrows); after any other failure the page still shows the
          // player it resolved, with a retry
          if (isNotFound(err) && isStored(this.playerDetail()!)) this.lookupNotFound.set(true);
          else if (isNotFound(err)) this.playerDetail.set(null);
          else if (err instanceof HttpErrorResponse && err.status === 503) return this.#pageErrorHandler(err);
          else this.trackFailure.set({ error: err });
          return EMPTY;
        }),
      )
      .subscribe({
        next: player => {
          if (!player) return; // the API took us for a bot and recorded nothing
          const wasTracked = isTrackedFor(this.playerDetail()!, offset);
          this.lookupNotFound.set(false);
          this.updatePlayer(player);
          this.trackFailure.set(
            player.refreshFailed ? { hint: 'The hiscores aren’t responding. Try again in a minute.' } : undefined,
          );
          // tracking an offset stores its first entry, so load it
          if (!wasTracked && isTrackedFor(player, offset)) this.history.reloadFirstPage();
        },
        error: () => undefined, // already shown by #pageErrorHandler
      });
  }
}

/**
 * Whether the player has a history for `scrapingOffset`: tracked there, or paused (still has the history). An untracked
 * player, such as a preview of one that isn't stored, has neither.
 */
function isTrackedFor(player: Player, scrapingOffset: number): boolean {
  return !!(player.scrapingOffsets?.includes(scrapingOffset) || player.pausedScrapingOffsets?.includes(scrapingOffset));
}

/** Keeps a date on one line */
function unbroken(day: string): string {
  return day.replaceAll(' ', '\u00a0');
}
