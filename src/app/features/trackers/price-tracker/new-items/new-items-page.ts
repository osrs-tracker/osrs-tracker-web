import { DecimalPipe, formatDate, isPlatformServer } from '@angular/common';
import {
  Component,
  DOCUMENT,
  ElementRef,
  Injector,
  PLATFORM_ID,
  TransferState,
  afterNextRender,
  computed,
  inject,
  makeStateKey,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { forkJoin, map, of, tap } from 'rxjs';
import { announceChanges } from '@app/common/a11y/announcer';
import { OsrsPricesRepo, TimeSpan } from '@app/common/api/osrs-prices-repo';
import { PRICE_WORLD, priceTrackerPath, worldKey } from '@app/common/api/price-world';
import { NewItem, OsrsTrackerRepo } from '@app/common/api/osrs-tracker-repo';
import { Icon } from '@app/common/icon/icon';
import { LoadError } from '@app/common/ui/loading/load-error';
import { Skeleton } from '@app/common/ui/loading/skeleton';
import { Tooltip } from '@app/common/ui/tooltip/tooltip';
import { LucideArrowLeft } from '@lucide/angular';
import { formatTableNumber, staleAge } from '../tables/price-table';
import { DetailsToggle } from '../tables/details-toggle';
import { focusAddedRow } from '../tables/focus-added-row';
import { ITEM_SKELETON_WIDTHS, ItemCellSkeleton } from '../tables/item-cell-skeleton';
import { StaleNote, StalePrice } from '../tables/stale-price';
import { yesterdayStart } from '../utc-day';

/** All the API sends; the page shows them 25 at a time */
const LIMIT = 100;
const PAGE_SIZE = 25;
/** The day the API began dating items: those it had before aren't listed (it kept no history to backfill from) */
export const DATED_SINCE = new Date(Date.UTC(2026, 9, 25));

export interface ItemPrices {
  price: number | null;
  tradedAt: number | null;
  volume: number;
}

/** The new items' prices by id, and when they were loaded (ms): the age of a price counts from there */
export interface NewItemPrices {
  byId: Record<number, ItemPrices>;
  loadedAt: number;
}

export interface AddedDay {
  label: string;
  items: NewItem[];
}

/**
 * The server hands the browser the prices of all the listed items (they're few), so hydration and "Show 25 more" fetch
 * nothing. After a client-side navigation, or when the server's prices failed, the browser loads the Wiki's lists itself.
 */
@Component({
  selector: 'new-items-page',
  templateUrl: './new-items-page.html',
  imports: [
    DecimalPipe,
    RouterLink,
    LucideArrowLeft,
    DetailsToggle,
    ItemCellSkeleton,
    Icon,
    LoadError,
    Skeleton,
    StaleNote,
    StalePrice,
    Tooltip,
  ],
})
export default class NewItemsPage {
  private readonly osrsTrackerRepo = inject(OsrsTrackerRepo);
  private readonly osrsPricesRepo = inject(OsrsPricesRepo);
  private readonly world = inject(PRICE_WORLD);
  protected readonly trackerPath = priceTrackerPath(this.world);
  protected readonly hardcore = this.world === 'hardcore';
  protected readonly title = this.hardcore ? 'New on the Hardcore Worlds GE' : 'New on the GE';
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly transferState = inject(TransferState);
  private readonly isServer = isPlatformServer(inject(PLATFORM_ID));

  private readonly pricesKey = makeStateKey<NewItemPrices>(worldKey(this.world, 'new-items-prices'));

  /** Read once, on the first render: a retry or a later visit loads the lists */
  private transferred = this.isServer ? null : this.transferState.get(this.pricesKey, null);

  readonly items = rxResource({ stream: () => this.osrsTrackerRepo.getNewItems(LIMIT) });

  readonly prices = rxResource({
    // Nothing to price without items: `undefined` keeps the resource idle
    params: () =>
      this.items.hasValue() && this.items.value().length ? this.items.value().map(item => item.id) : undefined,
    stream: ({ params: ids }) => {
      const transferred = this.transferred;
      this.transferred = null;
      if (transferred && ids.every(id => id in transferred.byId)) return of(transferred);

      return forkJoin({
        latest: this.osrsPricesRepo.getAllLatestPrices(this.world),
        day: this.osrsPricesRepo.getAveragePrices(TimeSpan.DAY, yesterdayStart(), this.world),
      }).pipe(
        map(({ latest, day }): NewItemPrices => {
          const byId = Object.fromEntries(
            ids.map((id): [number, ItemPrices] => {
              const { high, highTime } = latest[id] ?? {};
              return [
                id,
                {
                  price: high ?? null,
                  tradedAt: high ? highTime * 1000 : null,
                  volume: (day[id]?.highPriceVolume ?? 0) + (day[id]?.lowPriceVolume ?? 0),
                },
              ];
            }),
          );
          return { byId, loadedAt: Date.now() };
        }),
        tap(prices => {
          if (this.isServer) this.transferState.set(this.pricesKey, prices);
        }),
      );
    },
  });

  /** On the server, failed prices render as loading, and the browser loads them itself */
  readonly pricesFailed = computed(() => !this.isServer && !!this.prices.error());

  readonly shown = signal(PAGE_SIZE);

  readonly days = computed((): AddedDay[] => {
    if (!this.items.hasValue()) return [];
    const days: AddedDay[] = [];
    for (const item of this.items.value().slice(0, this.shown())) {
      const label = formatDate(item.addedAt, 'EEEE d MMMM y', 'en-US', 'UTC');
      if (days.at(-1)?.label === label) days.at(-1)!.items.push(item);
      else days.push({ label, items: [item] });
    }
    return days;
  });

  readonly total = computed(() => (this.items.hasValue() ? this.items.value().length : 0));
  readonly shownCount = computed(() => Math.min(this.shown(), this.total()));
  readonly more = computed(() => Math.min(PAGE_SIZE, this.total() - this.shownCount()));

  readonly expanded = signal<number | null>(null);

  readonly datedSince = formatDate(DATED_SINCE, 'd MMMM y', 'en-US', 'UTC');

  readonly skeletons = ITEM_SKELETON_WIDTHS;

  protected readonly formatTableNumber = formatTableNumber;

  private readonly announcement = computed(() => {
    if (this.items.error()) return 'New items didn’t load.';
    if (this.pricesFailed()) return 'Prices didn’t load.';
    if (!this.items.hasValue()) return null;
    if (!this.total()) return `No new items since ${this.datedSince}.`;
    return `Showing ${this.shownCount()} of ${this.total()} items.`;
  });

  constructor() {
    afterNextRender(() => this.transferState.remove(this.pricesKey));
    announceChanges(this.announcement);
  }

  showMore(): void {
    const added = { index: this.shownCount(), from: this.document.activeElement };
    this.shown.update(shown => shown + PAGE_SIZE);
    afterNextRender(() => focusAddedRow(this.elementRef.nativeElement, added), { injector: this.injector });
  }

  toggleDetails(id: number): void {
    this.expanded.update(expanded => (expanded === id ? null : id));
  }

  pricesOf(id: number): ItemPrices | null {
    return this.prices.hasValue() ? (this.prices.value().byId[id] ?? null) : null;
  }

  staleFor(prices: ItemPrices): string | null {
    return prices.tradedAt !== null ? staleAge(prices.tradedAt, this.prices.value()!.loadedAt) : null;
  }
}
