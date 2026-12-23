import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, TransferState, makeStateKey, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GTAG_TOKEN } from '@app/common/analytics/gtag-token';
import { PRICE_WORLD, PriceWorld } from '@app/common/api/price-world';
import { config } from '@config/config';
import PriceTablePage from './price-table-page';
import { TableRow } from './price-table';
import { mainPriceLinks } from '../testing/main-price-links';

// 60 items that each alch for a profit, the first the most; traded a minute before `now`
const now = 1_792_243_860_000;
const items = Array.from({ length: 60 }, (_, i) => ({
  id: 1000 + i,
  name: `Item ${String(i).padStart(2, '0')}`,
  icon: 'x.png',
  members: i % 2 === 0,
  highalch: 10_000 - i,
  limit: 70,
}));
const latest = {
  561: { high: 143, highTime: now / 1000 - 60, low: 141, lowTime: now / 1000 - 60 },
  ...Object.fromEntries(
    items.map(item => [item.id, { high: 5000, highTime: now / 1000 - 60, low: 4900, lowTime: now / 1000 - 60 }]),
  ),
};
const day = Object.fromEntries(items.map(item => [item.id, { highPriceVolume: 1000, lowPriceVolume: 1000 }]));

describe('PriceTablePage', () => {
  let fixture: ComponentFixture<PriceTablePage>;
  let httpTesting: HttpTestingController;

  function setUp(
    platform: 'browser' | 'server',
    transferred?: { rows: TableRow[]; total: number },
    query = '',
    world: PriceWorld = 'main',
  ) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideLocationMocks(),
        { provide: PLATFORM_ID, useValue: platform },
        { provide: GTAG_TOKEN, useValue: null },
        { provide: PRICE_WORLD, useValue: world },
      ],
    });
    if (transferred)
      TestBed.inject(TransferState).set(makeStateKey<object>('price-table-high-alch'), {
        ...transferred,
        natureRune: 143,
        loadedAt: now,
      });
    TestBed.inject(Location).replaceState(`/trackers/price/high-alch${query && '?'}${query}`);
    httpTesting = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PriceTablePage);
    fixture.componentRef.setInput('kind', 'high-alch');
  }

  function flushLists(world: PriceWorld = 'main') {
    const base = config.pricesBaseUrl[world];
    TestBed.tick();
    httpTesting.expectOne(`${base}/mapping`).flush(items);
    httpTesting.expectOne(`${base}/latest`).flush({ data: latest });
    httpTesting.expectOne(req => req.url === `${base}/24h`).flush({ data: day, timestamp: 0 });
  }

  const rowNames = () =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody th')].map(th => th.textContent?.trim());

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });

  afterEach(() => {
    httpTesting.verify();
    vi.useRealTimers();
  });

  it("renders the server's rows without fetching, and loads the lists on the first change", async () => {
    const row: TableRow = {
      id: 1149,
      name: 'Dragon med helm',
      icon: 'x.png',
      members: true,
      buy: 58532,
      alch: 60000,
      key: 1325,
      perLimit: 10_600,
      limit: 8,
      volume: 24_766,
      tradedAt: now,
      natureRune: 143,
    };
    setUp('browser', { rows: [row], total: 1448 });
    await fixture.whenStable();

    expect(rowNames()).toEqual(['Dragon med helm']);
    expect(fixture.nativeElement.textContent).toContain('Showing 1 of 1,448 items');
    expect(fixture.nativeElement.textContent).toContain('+1,325');
    httpTesting.expectNone(() => true);

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('thead button')!.click();
    TestBed.tick();
    expect(rowNames()).toEqual(['Dragon med helm']);
    // the server's rows don't follow the new sort yet
    expect(fixture.nativeElement.textContent).toContain('Updating…');
    expect(fixture.nativeElement.textContent).not.toContain('Showing 1 of');
    flushLists();
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).not.toContain('Updating…');
    expect(rowNames()[0]).toBe('Item 00');
  });

  it('reads the Hardcore Worlds prices and links its rows and back links under hardcore', async () => {
    setUp('browser', undefined, '', 'hardcore');
    flushLists('hardcore');
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toBe('Hardcore Worlds high-alch profit');
    const hrefs = [...page.querySelectorAll('a')].map(a => a.getAttribute('href'));
    expect(hrefs).toContain('/trackers/price/hardcore');
    expect(hrefs).toContain('/trackers/price/hardcore/margins');
    expect(hrefs).toContain('/trackers/price/hardcore/1000');
    expect(mainPriceLinks(hrefs)).toEqual([]);
  });

  it('loads the lists straight away without transferred rows, shows 25 at a time', async () => {
    setUp('browser');
    TestBed.tick();
    expect(fixture.nativeElement.querySelectorAll('skeleton').length).toBeGreaterThan(0);

    flushLists();
    await fixture.whenStable();
    expect(rowNames()).toHaveLength(25);
    expect(rowNames()[0]).toBe('Item 00');
    expect(fixture.nativeElement.textContent).toContain('Showing 25 of 60 items');

    const more = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(button =>
      button.textContent?.includes('Show 25 more'),
    );
    document.body.append(fixture.nativeElement);
    more!.focus();
    more!.click();
    await fixture.whenStable();
    expect(rowNames()).toHaveLength(50);
    expect(document.activeElement?.textContent?.trim()).toBe('Item 25');
  });

  it('hands the browser only the first 25 rows of the default view from the server', async () => {
    setUp('server');
    flushLists();
    await fixture.whenStable();

    const view = TestBed.inject(TransferState).get(
      makeStateKey<{ rows: TableRow[]; total: number }>('price-table-high-alch'),
      null,
    );
    expect(view?.rows).toHaveLength(25);
    expect(view?.total).toBe(60);
    expect(rowNames()).toHaveLength(25);
  });

  // just after 00:00 UTC, when no row passes the volume filter
  it('renders as loading and transfers nothing when the day has no volumes yet', async () => {
    // Hardcore Worlds, as the server keeps the main lists from an earlier test
    setUp('server', undefined, '', 'hardcore');
    const set = vi.spyOn(TestBed.inject(TransferState), 'set');
    const base = config.pricesBaseUrl.hardcore;
    TestBed.tick();
    httpTesting.expectOne(`${base}/mapping`).flush(items);
    httpTesting.expectOne(`${base}/latest`).flush({ data: latest });
    httpTesting.expectOne(req => req.url === `${base}/24h`).flush({ data: {}, timestamp: 0 });
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).not.toContain('No items match');
    expect(fixture.nativeElement.querySelectorAll('tbody skeleton').length).toBeGreaterThan(0);
    expect(set).not.toHaveBeenCalledWith(expect.stringContaining('price-table'), expect.anything());
  });

  it("renders the URL's view on the server and transfers it", async () => {
    setUp('server', undefined, 'q=item%200&sort=volume');
    // Spied, as with lists kept from an earlier test the view is set during the first render, which the test's
    // `afterNextRender` then removes (the server runs none)
    const set = vi.spyOn(TestBed.inject(TransferState), 'set');
    TestBed.tick();
    // The server keeps the lists for every render, so an earlier test may have loaded them
    httpTesting.match(`${config.pricesBaseUrl.main}/mapping`).forEach(req => req.flush(items));
    httpTesting.match(`${config.pricesBaseUrl.main}/latest`).forEach(req => req.flush({ data: latest }));
    httpTesting
      .match(req => req.url === `${config.pricesBaseUrl.main}/24h`)
      .forEach(req => req.flush({ data: day, timestamp: 0 }));
    await fixture.whenStable();

    expect(set).toHaveBeenCalledWith('price-table-high-alch', expect.objectContaining({ total: 10 }));
    expect(rowNames()).toHaveLength(10);
  });

  it('writes a changed option to the URL, leaving the others', async () => {
    setUp('browser', undefined, 'q=item%200');
    flushLists();
    await fixture.whenStable();
    expect(rowNames()).toHaveLength(10);

    const volume = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#price-table-volume')!;
    volume.value = 'any';
    volume.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    // The test has no routes, so the page is the root
    expect(TestBed.inject(Location).path()).toBe('/?q=item%200&volume=any');
  });

  // phones hide the price columns, which carry the clock on wider screens
  it.each([
    { sort: 'key', clocks: 2, beside: 'the profit too' },
    { sort: 'buy', clocks: 1, beside: 'only the price when it is the sorted column' },
  ])('puts the clock on old prices beside $beside', async ({ sort, clocks }) => {
    setUp('browser', undefined, `volume=any&sort=${sort}`);
    vi.setSystemTime(now + 3 * 60 * 60 * 1000);
    flushLists();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('tbody tr').querySelectorAll('stale-price')).toHaveLength(clocks);
  });

  it("opens a row's details with the values phones hide", async () => {
    setUp('browser');
    flushLists();
    await fixture.whenStable();

    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const details = (fixture.nativeElement as HTMLElement).querySelector(`#${button.getAttribute('aria-controls')}`);
    expect([...details!.querySelectorAll('dt')].map(dt => dt.textContent?.trim())).toEqual([
      'Buy price',
      'Alch value',
      'Buy limit',
      'Per limit',
      'Daily volume',
    ]);
    expect(details!.textContent).toContain('+339,990');

    // sorted by another column, the profit keeps its own column on phones
    const sort = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#price-table-sort')!;
    sort.value = 'perLimit';
    sort.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('dl').textContent).not.toContain('Profit');
    expect(fixture.nativeElement.querySelector('dl').textContent).not.toContain('Per limit');
  });
});
