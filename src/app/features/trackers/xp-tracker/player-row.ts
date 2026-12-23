import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, PLATFORM_ID, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { getOverallXpDiff } from '@osrs-tracker/hiscores';
import { HiscoreEntry, overallOf, Player } from '@osrs-tracker/models';
import { Observable, catchError, map, switchMap, throwError } from 'rxjs';
import { LoadError } from '@app/common/ui/loading/load-error';
import { Skeleton } from '@app/common/ui/loading/skeleton';
import { CapitalizePipe } from '@app/common/format/capitalize-pipe';
import { timeAgo } from '@app/common/format/time-ago-pipe';
import { liveTable, OsrsProxyRepo } from '@app/common/api/osrs-proxy-repo';
import { OsrsTrackerRepo } from '@app/common/api/osrs-tracker-repo';
import { AnalyticsService } from '@app/common/analytics/analytics-service';
import { AccountTile } from './account-tile';
import { progressRun } from './player-detail/progress-run';
import { XpTrackerStore } from './xp-tracker-store';

interface PlayerRowData {
  player: Player;
  /** XP gained since the player was last tracked, `null` when they haven't been tracked at this offset yet. */
  overallDiff: number | null;
  /** Their progress was reset (or the name went to a smaller account) since the last check */
  reset: boolean;
  totalLevel: number | null;
}

@Component({
  selector: 'a[player-row]',
  template: `
    @if (playerDetails(); as playerDetails) {
      <account-tile [account]="playerDetails" />
    } @else {
      <skeleton class="size-10 rounded-xl" />
    }

    <span class="flex flex-1 flex-col gap-1 min-w-0">
      <span
        class="truncate text-lg/5 max-sm:text-base/5 font-bold text-strong"
        [title]="_username() | capitalizeWords"
        >{{ _username() | capitalizeWords }}</span
      >
      @if (loading()) {
        <skeleton class="max-sm:hidden h-3 w-24 my-0.5" />
      } @else if (overallDiffResource.error()) {
        <span class="max-sm:hidden truncate text-sm/4 text-muted">Couldn't load this player.</span>
      } @else if (totalLevel() !== null) {
        <!-- Phones leave out the total level, so a row is one line -->
        <span class="max-sm:hidden truncate text-sm/4 text-muted">Total level {{ totalLevel() | number }}</span>
      }
    </span>

    @if (loading()) {
      <skeleton class="h-4 w-22" />
    } @else if (overallDiffResource.error()) {
      <load-error
        compact
        source="player-row"
        message="Couldn't load this player."
        (retry)="overallDiffResource.reload()"
      />
    } @else if (reset()) {
      <span class="shrink-0 text-sm text-muted" [title]="resetTitle()"
        >Progress reset<span class="sr-only">, gains count again from the next check</span></span
      >
    } @else if (overallDiff() === null) {
      <span class="shrink-0 text-sm text-muted" title="This player hasn't been tracked at this offset yet.">
        Not tracked yet<span class="sr-only"> at this offset</span>
      </span>
    } @else if (overallDiff() === 0) {
      <span class="shrink-0 text-sm text-muted" [title]="xpTitle()"
        >No XP gained<span class="sr-only">{{ sinceText() }}</span></span
      >
    } @else {
      <span class="shrink-0 font-bold text-strong tabular-nums" [title]="xpTitle()">
        +{{ overallDiff() | number }} XP<span class="sr-only">{{ sinceText() }}</span>
      </span>
    }
  `,
  host: {
    class:
      'flex items-center gap-3 px-card py-3 border-b border-row bg-card hover:bg-row focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
  },
  imports: [AccountTile, CapitalizePipe, DecimalPipe, LoadError, Skeleton],
})
export class PlayerRow implements OnInit {
  private readonly analyticsService = inject(AnalyticsService);
  private readonly osrsProxyRepo = inject(OsrsProxyRepo);
  private readonly osrsTrackerRepo = inject(OsrsTrackerRepo);
  private readonly xpTrackerStore = inject(XpTrackerStore);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly username = input<string | null>(null);
  readonly player = input<Player | null>(null);
  readonly scrapingOffset = input.required<number>();

  readonly _username = computed(() => (this.player()?.username ?? this.username())!);

  readonly overallDiffResource = rxResource({
    params: () =>
      this.isBrowser ? { username: this.username(), player: this.player(), offset: this.scrapingOffset() } : undefined,
    stream: ({ params: { username, player, offset } }) =>
      player ? this.fetchFromPlayer(player, offset) : this.fetchFromUsername(username!, offset),
  });

  private readonly data = computed(() =>
    this.overallDiffResource.hasValue() ? (this.overallDiffResource.value() ?? null) : null,
  );

  readonly playerDetails = computed(() => this.player() ?? this.data()?.player ?? null);
  readonly overallDiff = computed(() => this.data()?.overallDiff ?? null);
  readonly totalLevel = computed(() => this.data()?.totalLevel ?? null);
  readonly reset = computed(() => !!this.data()?.reset);
  // The server renders skeletons, the browser fetches
  readonly loading = computed(() => !this.isBrowser || this.overallDiffResource.isLoading());

  private readonly lastTrackedAgo = computed(() => timeAgo(this.playerDetails()?.hiscoreEntries?.[0]?.date));
  readonly xpTitle = computed(() =>
    this.lastTrackedAgo()
      ? `XP gained since ${this._username()} was last tracked, ${this.lastTrackedAgo()}.`
      : `XP gained since ${this._username()} was last tracked.`,
  );
  readonly resetTitle = computed(
    () =>
      `${this._username()}'s XP dropped by more than half since the last check: gains count again from the next one.`,
  );
  /** The title's time span for screen readers and keyboard users, as part of the row link's name */
  readonly sinceText = computed(() => (this.lastTrackedAgo() ? `, since last tracked ${this.lastTrackedAgo()}` : ''));

  ngOnInit(): void {
    if (this.player() === null && this.username() === null) {
      throw new Error('Either player or username must be provided');
    }
  }

  private fetchFromUsername(username: string, offset: number): Observable<PlayerRowData> {
    // One after the other: the player's type says which table holds their live stats
    return this.osrsTrackerRepo
      .getPlayerInfo(username, offset, { includeLatestHiscoreEntry: true, preview: false })
      .pipe(
        catchError(err => {
          // Only the API knows a player no longer exists, so before the live hiscores: a 404 there also means unranked
          if (err instanceof HttpErrorResponse && err.status === 404) this.removeMissingPlayer(username);
          return throwError(() => err);
        }),
        switchMap(player => this.fetchFromPlayer(player, offset)),
      );
  }

  private fetchFromPlayer(player: Player, offset: number): Observable<PlayerRowData> {
    return this.osrsProxyRepo
      .getPlayerHiscore(player.username, offset, liveTable(player.type))
      .pipe(map(hiscore => this.toRowData(hiscore, player)));
  }

  private toRowData(hiscore: HiscoreEntry, player: Player): PlayerRowData {
    const lastTracked = player.hiscoreEntries?.[0];
    return {
      player,
      // a rollback or a correction lowers the XP a little, which isn't a negative gain
      overallDiff: lastTracked ? Math.max(0, getOverallXpDiff(hiscore, lastTracked)) : null,
      reset: !!lastTracked && !!progressRun([lastTracked], hiscore).resetAt,
      totalLevel: overallOf(hiscore).level,
    };
  }

  /** Never from the favourites: the visitor chose those, and a renamed player would be gone without a word */
  private removeMissingPlayer(username: string): void {
    if (this.xpTrackerStore.recentPlayers().includes(username)) {
      this.xpTrackerStore.removeRecentPlayer(username);
      this.analyticsService.trackEvent('remove_missing_player', { username });
    }
  }
}
