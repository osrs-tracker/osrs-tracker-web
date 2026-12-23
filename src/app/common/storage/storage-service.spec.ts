import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageKey } from './storage';
import { StorageService } from './storage-service';

describe('StorageService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] }));

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps going when the storage is full', () => {
    const service = TestBed.inject(StorageService);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });

    expect(() => service.setItem(StorageKey.DarkMode, 'true')).not.toThrow();
    expect(write).toHaveBeenCalledOnce();
    expect(service.getItem(StorageKey.DarkMode)).toBeNull();
  });

  it("follows another tab's changes to its keys and a cleared storage, until it's destroyed", () => {
    const callback = vi.fn();
    const changed = (key: string | null): boolean => window.dispatchEvent(new StorageEvent('storage', { key }));
    TestBed.inject(StorageService).onOtherTabChange([StorageKey.XpTrackerFavoritePlayers], callback);

    changed(StorageKey.DarkMode);
    expect(callback).not.toHaveBeenCalled();
    changed(StorageKey.XpTrackerFavoritePlayers);
    expect(callback).toHaveBeenCalledTimes(1);
    changed(null);
    expect(callback).toHaveBeenCalledTimes(2);

    TestBed.resetTestingModule();
    changed(StorageKey.XpTrackerFavoritePlayers);
    expect(callback).toHaveBeenCalledTimes(2);
  });
});
