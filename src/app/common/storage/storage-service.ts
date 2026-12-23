import { DestroyRef, inject, Service } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { WINDOW } from '@app/core/platform/window-token';
import { filter, fromEvent } from 'rxjs';
import { StorageKey } from './storage';

/**
 * Reading `localStorage` throws when the browser blocks site data, and writing when it's full. Nothing is stored then:
 * choices last until the page is closed instead of breaking it.
 */
@Service()
export class StorageService {
  private readonly window = inject(WINDOW);
  private readonly destroyRef = inject(DestroyRef);

  getItem(key: StorageKey): string | null {
    return this.attempt(storage => storage.getItem(key)) ?? null;
  }

  setItem(key: StorageKey, value: string): void {
    this.attempt(storage => storage.setItem(key, value));
  }

  removeItem(key: StorageKey): void {
    this.attempt(storage => storage.removeItem(key));
  }

  /** Calls back when another tab changed one of the keys, or cleared the storage */
  onOtherTabChange(keys: readonly StorageKey[], callback: () => void): void {
    if (!this.window) return;
    fromEvent<StorageEvent>(this.window, 'storage')
      .pipe(
        filter(({ key }) => key === null || keys.some(watched => watched === key)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(callback);
  }

  private attempt<T>(use: (storage: Storage) => T): T | undefined {
    try {
      return this.window ? use(this.window.localStorage) : undefined;
    } catch {
      return undefined;
    }
  }
}
