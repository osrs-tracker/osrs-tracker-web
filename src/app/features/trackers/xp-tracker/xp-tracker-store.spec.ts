import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StorageKey } from '@app/common/storage/storage';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { XpTrackerStore } from './xp-tracker-store';

describe('XpTrackerStore', () => {
  function createStore(stored: Partial<Record<StorageKey, string>>): InstanceType<typeof XpTrackerStore> {
    Object.entries(stored).forEach(([key, value]) => localStorage.setItem(key, value));
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    return TestBed.inject(XpTrackerStore);
  }

  afterEach(() => localStorage.clear());

  it('loads the stored state', () => {
    const store = createStore({
      [StorageKey.XpTrackerRecentPlayers]: '["ToxSick"]',
      [StorageKey.XpTrackerFavoritePlayers]: '["the fraking"]',
      [StorageKey.XpTrackerScrapingOffset]: '2',
    });

    expect(store.recentPlayers()).toEqual(['ToxSick']);
    expect(store.favoritePlayers()).toEqual(['the fraking']);
    expect(store.scrapingOffset()).toBe(2);
  });

  it('falls back to the defaults when the stored state is corrupt', () => {
    const store = createStore({
      [StorageKey.XpTrackerRecentPlayers]: '["ToxSick"',
      [StorageKey.XpTrackerFavoritePlayers]: '{"0":"ToxSick"}',
      [StorageKey.XpTrackerScrapingOffset]: 'abc',
    });

    expect(store.recentPlayers()).toEqual([]);
    expect(store.favoritePlayers()).toEqual([]);
    expect(store.scrapingOffset()).toBe(0);
  });

  it('drops stored entries that are not names', () => {
    const store = createStore({ [StorageKey.XpTrackerFavoritePlayers]: '[null, "ToxSick", 5]' });

    expect(store.favoritePlayers()).toEqual(['ToxSick']);
  });

  it("keeps a favourite another tab added when this tab adds one, and this tab's offset", () => {
    const store = createStore({ [StorageKey.XpTrackerScrapingOffset]: '2' });

    localStorage.setItem(StorageKey.XpTrackerScrapingOffset, '5');
    localStorage.setItem(StorageKey.XpTrackerFavoritePlayers, '["ToxSick"]');
    window.dispatchEvent(new StorageEvent('storage', { key: StorageKey.XpTrackerFavoritePlayers }));
    store.toggleFavoritePlayer('the fraking');

    expect(JSON.parse(localStorage.getItem(StorageKey.XpTrackerFavoritePlayers)!)).toEqual(['the fraking', 'ToxSick']);
    expect(store.scrapingOffset()).toBe(2);
  });

  it('works for as long as the page is open when the browser blocks storage', () => {
    const blocked = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    });
    const store = createStore({});
    store.toggleFavoritePlayer('ToxSick');
    blocked.mockRestore();

    expect(store.favoritePlayers()).toEqual(['ToxSick']);
  });
});
