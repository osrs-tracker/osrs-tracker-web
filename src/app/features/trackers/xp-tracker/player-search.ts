import { booleanAttribute, Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AnalyticsService } from '@app/common/analytics/analytics-service';
import { LucideSearch } from '@lucide/angular';

@Component({
  selector: 'player-search',
  host: { class: 'block w-full' },
  template: `
    <form autocomplete="off" class="search-box" [class.bg-ground]="onCard()">
      <ng-content select="[leading]" />
      <label for="player-search" class="sr-only">{{ label() }}</label>
      <input
        id="player-search"
        type="search"
        class="search-box-input"
        [placeholder]="placeholder()"
        name="player"
        [(ngModel)]="usernameQuery"
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="search"
      />
      <button
        type="submit"
        class="button--primary search-box-button"
        [routerLink]="usernameQuery() ? ['/trackers/xp', usernameQuery()] : '.'"
        (click)="trackSearch()"
      >
        <svg lucideSearch class="size-4.5" strokeWidth="2.5" />
        <span class="max-sm:sr-only">Search</span>
      </button>
    </form>
  `,
  imports: [FormsModule, RouterLink, LucideSearch],
})
export class PlayerSearch {
  private readonly analyticsService = inject(AnalyticsService);

  readonly label = input('Player name');
  readonly placeholder = input('Player name, e.g. Zezima');
  /** The box is card-coloured itself, so on a card it takes the page's colour */
  readonly onCard = input(false, { transform: booleanAttribute });

  readonly usernameQuery = signal('');

  trackSearch(): void {
    if (this.usernameQuery().trim()) this.analyticsService.trackSearch('player', this.usernameQuery());
  }
}
