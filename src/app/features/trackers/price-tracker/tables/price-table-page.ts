import { DecimalPipe, Location, isPlatformServer } from '@angular/common';
import {
  Component,
  DOCUMENT,
  ElementRef,
  Injector,
  PLATFORM_ID,
  TransferState,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  makeStateKey,
  signal,
  untracked,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, map, tap } from 'rxjs';
import { announceChanges } from '@app/common/a11y/announcer';
import { AnalyticsService } from '@app/common/analytics/analytics-service';
import { LatestPriceList, OsrsPricesRepo, TimeSpan } from '@app/common/api/osrs-prices-repo';
import { PRICE_WORLD, priceTrackerPath, worldKey } from '@app/common/api/price-world';
import { formatWhole } from '@app/common/format/number-format';
import { Icon } from '@app/common/icon/icon';
import { Segmented, SegmentedOption } from '@app/common/ui/controls/segmented';
import { readQueryParams, replaceQueryParams } from '@app/core/routing/query-state';
import { LucideArrowDown, LucideArrowLeft, LucideArrowRight, LucideSearch } from '@lucide/angular';
import { LoadError } from '@app/common/ui/loading/load-error';
import { Skeleton } from '@app/common/ui/loading/skeleton';
import { InfoTooltip } from '@app/common/ui/tooltip/info-tooltip';
import { Tooltip } from '@app/common/ui/tooltip/tooltip';
import { isGeTaxExempt } from '../item-detail/ge-tax';
import { MarginBreakdown } from '../margin-breakdown';
import { yesterdayStart } from '../utc-day';
import {
  BuyAt,
  Members,
  SortKey,
  TableKind,
  TableOptions,
  TableRow,
  Volume,
  buildRows,
  formatTableNumber,
  natureRunePrice,
  optionsFromParams,
  optionsToParams,
  staleAge,
  viewRows,
} from './price-table';
import { DetailsToggle } from './details-toggle';
import { AddedRows, focusAddedRow } from './focus-added-row';
import { ITEM_SKELETON_WIDTHS, ItemCellSkeleton } from './item-cell-skeleton';
import { StaleNote, StalePrice } from './stale-price';

/** All the server renders and transfers */
const PAGE_SIZE = 25;

/** What the server hands the browser: the default view's first page, as the lists themselves are about 1.6 MB */
interface TableView {
  rows: TableRow[];
  total: number;
  natureRune: number;
  /** When the lists were loaded, in ms: the age of a price counts from here */
  loadedAt: number;
}

interface Column {
  key: SortKey;
  label: string;
  tip: string;
}

/**
 * The server renders the default view's first 25 rows from its copies of the Wiki's lists and transfers only those, so
 * hydration fetches nothing. The browser loads the lists on the first change of a control (or straight away after a
 * client-side navigation, or when the server's render failed), and from then on works out every view itself.
 */
@Component({
  selector: 'price-table-page',
  templateUrl: './price-table-page.html',
  imports: [
    DecimalPipe,
    RouterLink,
    LucideArrowLeft,
    LucideArrowRight,
    LucideSearch,
    DetailsToggle,
    ItemCellSkeleton,
    Icon,
    InfoTooltip,
    LoadError,
    MarginBreakdown,
    Segmented,
    Skeleton,
    StaleNote,
    StalePrice,
    Tooltip,
    LucideArrowDown,
  ],
})
export default class PriceTablePage {
  private readonly analyticsService = inject(AnalyticsService);
  private readonly osrsPricesRepo = inject(OsrsPricesRepo);
  private readonly world = inject(PRICE_WORLD);
  private readonly transferState = inject(TransferState);
  private readonly isServer = isPlatformServer(inject(PLATFORM_ID));
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /** Set by "Show 25 more" until its rows are in */
  private added: AddedRows | null = null;

  readonly kind = input.required<TableKind>();

  /** Read once (the server renders that view) */
  readonly options = linkedSignal(() => optionsFromParams(this.kind(), readQueryParams(this.router, this.location)));
  readonly shown = linkedSignal({ source: this.options, computation: () => PAGE_SIZE });
  readonly expanded = linkedSignal<TableOptions, number | null>({ source: this.options, computation: () => null });
  /** Browser only: whether the lists are needed, once a control has changed or nothing was transferred */
  private readonly interacted = signal(false);

  private readonly stateKey = computed(() =>
    makeStateKey<TableView>(worldKey(this.world, `price-table-${this.kind()}`)),
  );
  /** Read once, on the first render: removed afterwards, so a later visit loads the lists */
  private readonly transferred = computed(() => (this.isServer ? null : this.transferState.get(this.stateKey(), null)));

  /**
   * Its own `computed`: `resource` reloads whenever a signal its `params` reads changes, even to the same params, so
   * `interacted` turning true after the lists loaded would load them again
   */
  private readonly listsNeeded = computed(() => this.isServer || this.interacted() || !this.transferred());

  readonly lists = rxResource({
    params: () => (this.listsNeeded() ? this.kind() : undefined),
    stream: ({ params: kind }) =>
      forkJoin({
        mapping: this.osrsPricesRepo.getItemMapping(this.world),
        latest: this.osrsPricesRepo.getAllLatestPrices(this.world),
        day: this.osrsPricesRepo.getAveragePrices(TimeSpan.DAY, yesterdayStart(), this.world),
      }).pipe(
        map(lists => {
          // A failed load, not a table without High alch's rune price
          natureRunePrice(lists.latest, 'instant-buy');
          natureRunePrice(lists.latest, 'instant-sell');
          return { ...lists, loadedAt: Date.now() };
        }),
        tap(lists => {
          const options = untracked(this.options);
          if (!this.isServer || lacksVolumes(lists.day, options)) return;
          const rows = buildRows(kind, options.buyAt, lists.mapping, lists.latest, lists.day);
          this.transferState.set(
            this.stateKey(),
            this.toView(viewRows(rows, options, lists.loadedAt), lists, options, PAGE_SIZE),
          );
        }),
      ),
  });

  private readonly buyAt = computed(() => this.options().buyAt);
  private readonly rows = computed(() => {
    if (!this.lists.hasValue()) return null;
    const { mapping, latest, day } = this.lists.value();
    return buildRows(this.kind(), this.buyAt(), mapping, latest, day);
  });

  readonly view = computed((): TableView | null => {
    const rows = this.rows();
    if (!rows || !this.lists.hasValue()) return this.transferred();
    const lists = this.lists.value();
    const options = this.options();
    if (this.isServer && lacksVolumes(lists.day, options)) return null;
    return this.toView(viewRows(rows, options, lists.loadedAt), lists, options, this.shown());
  });

  /**
   * On the server a failed load renders as loading, and the browser loads the lists itself. Not while Try again reloads
   * them, as `error()` keeps the failure until then.
   */
  readonly failed = computed(() => !this.isServer && !!this.lists.error() && !this.lists.isLoading());
  /** The rows shown are still the server's, so they don't follow the control that was just changed */
  readonly updating = computed(() => this.lists.isLoading() && !!this.view());

  readonly emptyMessage = computed(() =>
    this.query() ? `No items match “${this.query()}”.` : 'No items match these filters.',
  );
  readonly emptyHint = computed(() => {
    if (!this.query()) return 'Pick a lower volume, or All items.';
    const { volume, members } = this.options();
    return volume === 'any' && members === 'all'
      ? 'Check the spelling.'
      : 'Check the spelling, or pick Any volume and All items.';
  });

  private readonly announcement = computed(() => {
    if (this.failed()) return 'Prices didn’t load.';
    const view = this.view();
    if (!view || this.updating()) return null;
    if (!view.rows.length) return `${this.emptyMessage()} ${this.emptyHint()}`;

    const { sort, dir } = this.options();
    const column = this.columns().find(column => column.key === sort)?.label ?? '';
    const matching = this.query() ? ` matching “${this.query()}”` : '';
    return (
      `Showing ${formatWhole(view.rows.length)} of ${formatWhole(view.total)} ${view.total === 1 ? 'item' : 'items'}` +
      `${matching}, by ${column}, ${dir === 'desc' ? 'highest' : 'lowest'} first.`
    );
  });

  protected readonly trackerPath = priceTrackerPath(this.world);
  protected readonly hardcore = this.world === 'hardcore';

  readonly isHighAlch = computed(() => this.kind() === 'high-alch');
  readonly title = computed(() => {
    const title = this.isHighAlch() ? 'High-alch profit' : 'Margins';
    return this.hardcore ? `Hardcore Worlds ${title.toLowerCase()}` : title;
  });
  readonly query = computed(() => this.options().query.trim());
  readonly caption = computed(() => `${this.title()} at the latest prices`);

  readonly columns = computed((): Column[] => {
    const limit = { key: 'limit', label: 'Buy limit', tip: 'How many you can buy every 4 hours' } as const;
    const volume = { key: 'volume', label: 'Daily volume', tip: 'Trades yesterday (UTC)' } as const;
    if (this.isHighAlch()) {
      const rune = this.view()?.natureRune;
      return [
        {
          key: 'buy',
          label: 'Buy price',
          tip:
            this.buyAt() === 'instant-buy'
              ? 'The instant-buy price: what the item costs now'
              : 'The instant-sell price: what a buy offer pays once it fills',
        },
        { key: 'alch', label: 'Alch value', tip: 'Coins from High Level Alchemy' },
        {
          key: 'key',
          label: 'Profit',
          tip: `Alch value, minus the buy price and a nature rune${rune ? ` (${formatWhole(rune)} gp)` : ''}`,
        },
        limit,
        { key: 'perLimit', label: 'Per limit', tip: 'The profit on a full buy limit' },
        volume,
      ];
    }
    return [
      { key: 'buy', label: 'Buy at', tip: 'The instant-sell price: an offer at it buys from sellers' },
      { key: 'sell', label: 'Sell at', tip: 'The instant-buy price: an offer at it sells to buyers' },
      {
        key: 'key',
        label: 'Margin',
        tip: 'Sell at, minus buy at and the GE tax: 2% of the sell price, rounded down, at most 5M. Some items pay none',
      },
      limit,
      { key: 'perLimit', label: 'Per limit', tip: 'The margin on a full buy limit' },
      volume,
    ];
  });

  /** The columns narrow screens hide (all but the key and the sorted one), shown in a row's details */
  readonly detailColumns = computed(() =>
    this.columns().filter(({ key }) => key !== 'key' && key !== this.options().sort),
  );

  readonly memberOptions: SegmentedOption<Members>[] = [
    { value: 'all', label: 'All items' },
    { value: 'members', label: 'Members' },
    { value: 'f2p', label: 'Free-to-play' },
  ];
  readonly volumeOptions: { value: Volume; label: string }[] = [
    { value: 'any', label: 'Any' },
    { value: 100, label: '100+ a day' },
    { value: 1000, label: '1,000+ a day' },
    { value: 10000, label: '10,000+ a day' },
  ];
  readonly buyAtOptions: { value: BuyAt; label: string }[] = [
    { value: 'instant-buy', label: 'Instant buy' },
    { value: 'instant-sell', label: 'Instant sell' },
  ];

  readonly skeletons = ITEM_SKELETON_WIDTHS;

  protected readonly formatWhole = formatWhole;
  protected readonly formatTableNumber = formatTableNumber;
  protected readonly isGeTaxExempt = isGeTaxExempt;

  constructor() {
    afterNextRender(() => this.transferState.remove(this.stateKey()));
    announceChanges(this.announcement);
    effect(() => {
      const view = this.view();
      const added = this.added;
      if (!added || !view || this.updating()) return;
      this.added = null;
      afterNextRender(() => focusAddedRow(this.elementRef.nativeElement, added), { injector: this.injector });
    });
  }

  /** Any change to the view: the browser loads the lists, if it hasn't yet */
  setOptions(changes: Partial<TableOptions>): void {
    this.interacted.set(true);
    this.options.update(options => ({ ...options, ...changes }));
    replaceQueryParams(this.router, this.route, this.location, optionsToParams(this.kind(), this.options()));
  }

  pickMembers(members: Members): void {
    this.setOptions({ members });
    this.analyticsService.trackOption('price_table_members', members, this.world);
  }

  pickVolume(value: string): void {
    const volume = value === 'any' ? 'any' : (Number(value) as Volume);
    this.setOptions({ volume });
    this.analyticsService.trackOption('price_table_volume', volume, this.world);
  }

  pickBuyAt(buyAt: BuyAt): void {
    this.setOptions({ buyAt });
    this.analyticsService.trackOption('price_table_buy_at', buyAt, this.world);
  }

  sortBy(sort: SortKey, toggle = true): void {
    const { sort: current, dir } = this.options();
    this.setOptions(toggle && sort === current ? { dir: dir === 'desc' ? 'asc' : 'desc' } : { sort, dir: 'desc' });
    this.analyticsService.trackOption('price_table_sort', sort, this.world);
  }

  showMore(): void {
    this.added = { index: this.view()?.rows.length ?? 0, from: this.document.activeElement };
    this.interacted.set(true);
    // Before the lists load, this shows the server's rows; once they arrive, 50
    this.shown.update(shown => shown + PAGE_SIZE);
  }

  toggleDetails(id: number): void {
    this.expanded.update(expanded => (expanded === id ? null : id));
  }

  columnClass(key: SortKey, last = false): string {
    const sorted = key === this.options().sort;
    return (
      (key === 'limit' && !sorted ? 'max-lg:hidden ' : '') +
      (key === 'key' || sorted ? '' : 'max-md:hidden ') +
      (last ? 'md:pr-card' : '')
    );
  }

  detailValue(row: TableRow, key: SortKey): string {
    switch (key) {
      case 'key':
        return formatWhole(row.key, true);
      case 'perLimit':
        return row.perLimit === null ? '–' : formatWhole(row.perLimit, true);
      case 'limit':
        return row.limit === null ? '–' : formatWhole(row.limit);
      default:
        return formatWhole(row[key] ?? 0);
    }
  }

  /** For the clock beside the key on narrow screens: not when the sorted price, in view beside it, has its own */
  keyStaleFor(row: TableRow, view: TableView): string | null {
    const { sort } = this.options();
    if ((sort === 'buy' || sort === 'sell') && this.staleFor(row, view, sort)) return null;
    return this.staleFor(row, view);
  }

  /** A price cell passes its own side, so on Margins only the price that's old gets a clock */
  staleFor(row: TableRow, view: TableView, side?: 'buy' | 'sell'): string | null {
    if (this.options().volume !== 'any') return null;
    return staleAge((side && row.sides?.[side]) ?? row.tradedAt, view.loadedAt);
  }

  private toView(
    rows: TableRow[],
    lists: { latest: LatestPriceList; loadedAt: number },
    options: TableOptions,
    shown: number,
  ): TableView {
    return {
      rows: rows.slice(0, shown),
      total: rows.length,
      natureRune: natureRunePrice(lists.latest, options.buyAt),
      loadedAt: lists.loadedAt,
    };
  }
}

/**
 * Just after 00:00 UTC the day has no volumes yet, so no row passes the filter. The server then renders the table as
 * loading instead of "No items match", and transfers nothing: the browser loads the lists itself.
 */
function lacksVolumes(day: Record<string, unknown>, options: TableOptions): boolean {
  return options.volume !== 'any' && !Object.keys(day).length;
}
