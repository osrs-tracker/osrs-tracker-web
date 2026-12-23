import { inject } from '@angular/core';
import { patchState, signalStore, withHooks, withMethods, withState } from '@ngrx/signals';
import { StorageKey } from '@app/common/storage/storage';
import { StorageService } from '@app/common/storage/storage-service';
import { pushToFront, readStoredList, toggleInList, writeStoredList } from '@app/common/storage/stored-list';
import { config } from '@config/config';

const LIST_KEYS = [StorageKey.XpTrackerRecentPlayers, StorageKey.XpTrackerFavoritePlayers];

const samePlayer = (a: string, b: string): boolean => a === b;
const isPlayer = (value: unknown): value is string => typeof value === 'string';

class XpTrackerState {
  scrapingOffset = 0;
  recentPlayers: string[] = [];
  favoritePlayers: string[] = [];
}

export const XpTrackerStore = signalStore(
  { providedIn: 'root' },
  withState(new XpTrackerState()),
  withMethods(store => {
    const storageService = inject(StorageService);

    function loadLists(): void {
      patchState(store, {
        recentPlayers: readStoredList(storageService, StorageKey.XpTrackerRecentPlayers, isPlayer),
        favoritePlayers: readStoredList(storageService, StorageKey.XpTrackerFavoritePlayers, isPlayer),
      });
    }

    return {
      /** Each change writes a whole list, so one from another tab is read first or it would be overwritten */
      followOtherTabs(): void {
        storageService.onOtherTabChange(LIST_KEYS, loadLists);
      },

      loadFromStorage(): void {
        // Stored values can be corrupted or edited by hand, fall back to the defaults instead of breaking the page
        const scrapingOffset = Number(storageService.getItem(StorageKey.XpTrackerScrapingOffset) ?? '0');

        patchState(store, { scrapingOffset: Number.isInteger(scrapingOffset) ? scrapingOffset : 0 });
        loadLists();
      },

      setScrapingOffset(offset: number): void {
        storageService.setItem(StorageKey.XpTrackerScrapingOffset, String(offset));
        patchState(store, { scrapingOffset: offset });
      },

      pushRecentPlayer(username: string): void {
        const recentPlayers = pushToFront(store.recentPlayers(), username, samePlayer, config.maxStoredPlayers);
        writeStoredList(storageService, StorageKey.XpTrackerRecentPlayers, recentPlayers);
        patchState(store, { recentPlayers });
      },

      removeRecentPlayer(username: string): void {
        const recentPlayers = store.recentPlayers().filter(player => player !== username);

        writeStoredList(storageService, StorageKey.XpTrackerRecentPlayers, recentPlayers);
        patchState(store, { recentPlayers });
      },

      isFavoritePlayer(username: string): boolean {
        return store.favoritePlayers().includes(username);
      },

      toggleFavoritePlayer(username: string): void {
        const favoritePlayers = toggleInList(store.favoritePlayers(), username, samePlayer);
        writeStoredList(storageService, StorageKey.XpTrackerFavoritePlayers, favoritePlayers);
        patchState(store, { favoritePlayers });
      },
    };
  }),
  withHooks({
    onInit(store) {
      store.loadFromStorage();
      store.followOtherTabs();
    },
  }),
);
