import {
  afterNextRender,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  viewChild,
} from '@angular/core';
import { Player, PlayerStatus, PlayerType } from '@osrs-tracker/models';
import { format } from 'date-fns';
import { Icon } from '@app/common/icon/icon';
import { CapitalizePipe } from '@app/common/format/capitalize-pipe';
import { timeAgo, TimeAgoPipe } from '@app/common/format/time-ago-pipe';
import { focusFromScript } from '@app/common/a11y/focus-from-script';
import { AnalyticsService } from '@app/common/analytics/analytics-service';
import { AccountTile } from '../account-tile';
import { XpTrackerStore } from '../xp-tracker-store';
import { dayLabel } from './period';
import { trackedDay } from './tracked-day';
import { LucideExternalLink, LucideStar, LucideTriangleAlert } from '@lucide/angular';

export interface SavedHistory {
  text: string;
  /** "24 Sep to 20 Dec", after `text` */
  dates?: string;
}

export type TrackingState = 'tracked' | 'started' | 'untracked';

@Component({
  selector: 'player-header',
  template: `
    @let player = playerDetail();

    <account-tile large [account]="player" />

    <div class="flex flex-col gap-1.5 grow basis-0 sm:basis-60 min-w-0">
      <!-- On phones the combat level always sits under the name: whether it fits beside it changes when SOLIX loads,
           which shifted the page on a slow first visit -->
      <div class="flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-baseline gap-x-3 gap-y-1">
        <!-- Without its href it's plain text: they aren't on the hiscores to link to. The same element either way, so
             the name keeps the focus it has when a lookup finds them again -->
        <a
          class="flex items-center gap-2.5 min-w-0 text-strong"
          [class]="gone() ? '' : 'hover:text-accent'"
          [attr.target]="gone() ? null : '_blank'"
          [attr.rel]="gone() ? null : 'noopener'"
          [attr.title]="gone() ? null : 'Open on the Old School Hiscores'"
          [attr.href]="gone() ? null : hiscoreUrl()"
        >
          <!-- a one-word name too wide for a narrow phone breaks inside the word, keeping the icon beside it -->
          <h1 #name class="min-w-0 wrap-anywhere text-2xl sm:text-4xl leading-none font-bold">
            {{ player.username | capitalizeWords }}
          </h1>
          @if (!gone()) {
            <svg lucideExternalLink class="size-4.5 shrink-0 text-muted" />
            <span class="sr-only">(opens the Old School Hiscores in a new tab)</span>
          }
        </a>
        <span class="hidden sm:block self-center w-px h-5.5 bg-border" aria-hidden="true"></span>
        <span class="flex items-baseline gap-1.5 text-lg font-bold text-text tabular-nums" title="Combat level">
          <img class="size-3.75" icon alt="Combat level" name="combat" />{{ player.combatLevel }}
        </span>
      </div>
      <!-- When the hiscores don't respond the line says so, in place: a notice above would push the page down -->
      @if (stale()) {
        <!-- One run of text beside the icon, so on phones it wraps between words instead of between the parts -->
        <div class="flex items-start gap-1.5 text-base text-muted">
          <span class="flex items-center h-lh shrink-0"><svg lucideTriangleAlert class="size-4.5 stroke-amber" /></span>
          <p class="min-w-0">
            <span class="text-strong">{{ staleText() }}</span>
            ·
            <!-- aria-disabled, not disabled: a disabled button drops focus to <body> -->
            <button
              type="button"
              class="link font-bold aria-disabled:text-muted aria-disabled:cursor-wait"
              [attr.aria-disabled]="retrying() || null"
              (click)="onRetry($event)"
            >
              {{ retrying() ? 'Checking…' : 'Try again' }}
            </button>
          </p>
        </div>
      } @else if (gone()) {
        @let history = savedHistory();
        <!-- Phones have no room for "from" on the one line -->
        <p class="text-base text-muted min-h-lh text-balance">
          {{ history.text }}
          @if (history.dates) {
            <span class="max-sm:hidden">from </span>{{ history.dates }}
          }
        </p>
      } @else {
        <p class="text-base text-muted">
          @switch (trackingState()) {
            @case ('tracked') {
              <!-- trackedSince is unknown for a moment on another offset than the resolver's -->
              @if (resetAt(); as resetAt) {
                Since reset on {{ dayOf(resetAt) }}
              } @else if (player.trackedSince; as trackedSince) {
                History since {{ dayOf(trackedSince) }}
              } @else {
                Checked daily at {{ trackedAt() }}
              }
            }
            @case ('started') {
              @if (player.trackedSince; as trackedSince) {
                Tracking started {{ trackedSince | timeAgo }} ·
              }
              Checked daily at {{ trackedAt() }}
            }
            @case ('untracked') {
              Not tracked at {{ trackedAt() }} yet
            }
          }
        </p>
      }
    </div>

    <button
      type="button"
      class="flex items-center justify-center size-12 shrink-0 rounded-full border border-line bg-card hover:bg-row"
      [class]="isFavorite() ? 'text-amber' : 'text-muted'"
      [attr.aria-label]="isFavorite() ? 'Remove from favourites' : 'Add to favourites'"
      [title]="isFavorite() ? 'Remove from favourites' : 'Add to favourites'"
      (click)="toggleFavorite()"
    >
      <svg lucideStar class="size-5.5" [attr.fill]="isFavorite() ? 'currentColor' : 'none'" />
    </button>
  `,
  host: { class: 'flex flex-wrap items-center gap-4' },
  imports: [AccountTile, CapitalizePipe, Icon, TimeAgoPipe, LucideExternalLink, LucideStar, LucideTriangleAlert],
})
export class PlayerHeader {
  private readonly analyticsService = inject(AnalyticsService);
  private readonly xpTrackerStore = inject(XpTrackerStore);

  private readonly document = inject(DOCUMENT);
  private readonly name = viewChild.required<ElementRef<HTMLElement>>('name');

  readonly playerDetail = input.required<Player>();
  readonly trackingState = input.required<TrackingState>();
  readonly trackedAt = input.required<string>();
  readonly lastCheckedAt = input.required<Date | undefined>();
  /** The progress reset the history starts from, when it's in the loaded history */
  readonly resetAt = input<Date>();
  readonly stale = input(false);
  /** Why it's `stale`: the hiscores answered, without this player */
  readonly missed = input(false);
  /** No longer on the hiscores: `savedHistory` says what's left */
  readonly gone = input(false);
  readonly savedHistory = input<SavedHistory>({ text: '' });
  readonly retrying = input(false);
  readonly retry = output();

  readonly staleText = computed(() => {
    const checkedAt = this.lastCheckedAt();
    if (!this.missed()) return `Hiscores not responding: stats from ${timeAgo(checkedAt)}`;
    const stats = checkedAt ? `: stats from ${format(this.trackedDayOf(checkedAt), 'EEE d MMM')}` : '';
    return `Not found on the hiscores right now${stats}`;
  });

  readonly isFavorite = computed(() => this.xpTrackerStore.isFavoritePlayer(this.playerDetail().username));

  readonly hiscoreUrl = computed(() => {
    const player = this.playerDetail();
    return `https://secure.runescape.com/m=hiscore_oldschool${this.hiscoreType(player)}/hiscorepersonal?user1=${encodeURIComponent(player.username)}`;
  });

  /** Set by Try again when it had focus: the button goes once the hiscores respond */
  private retryFocused = false;

  constructor() {
    const injector = inject(Injector);
    effect(() => {
      if (this.stale() || !this.retryFocused) return;
      this.retryFocused = false;
      afterNextRender(
        () => {
          if (this.document.activeElement === this.document.body) {
            focusFromScript(this.name().nativeElement, { preventScroll: true });
          }
        },
        { injector },
      );
    });
  }

  onRetry(event: Event): void {
    this.retryFocused = this.document.activeElement === event.currentTarget;
    this.retry.emit();
  }

  /** As the day log dates it, with the year when it isn't this year */
  dayOf(check: Date | string): string {
    return dayLabel(this.trackedDayOf(check));
  }

  /** `trackedSince` is a string at runtime */
  private trackedDayOf(check: Date | string): Date {
    return trackedDay(new Date(check), this.xpTrackerStore.scrapingOffset());
  }

  toggleFavorite(): void {
    this.xpTrackerStore.toggleFavoritePlayer(this.playerDetail().username);

    this.analyticsService.trackEvent('toggle_favorite_player', {
      username: this.playerDetail().username,
      favorite: this.isFavorite(),
    });
  }

  private hiscoreType(player: Player): string {
    if (player.status === PlayerStatus.DeUltimated) return '_' + PlayerType.Ironman;
    if (player.status === PlayerStatus.DeIroned || player.type === PlayerType.Normal) return '';
    if (player.type === PlayerType.Hardcore && player.diedAsHardcore) return '_' + PlayerType.Ironman;
    return '_' + player.type;
  }
}
