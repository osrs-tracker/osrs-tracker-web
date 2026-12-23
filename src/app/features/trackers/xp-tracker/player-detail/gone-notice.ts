import { Component, input } from '@angular/core';
import { LucideSearchX } from '@lucide/angular';
import { PlayerSearch } from '../player-search';

/** Above the saved stats of a player who left the hiscores */
@Component({
  selector: 'gone-notice',
  template: `
    <div class="flex items-start gap-4 min-w-0">
      <span
        class="max-sm:hidden flex items-center justify-center size-11 shrink-0 rounded-xl bg-inner text-amber"
        aria-hidden="true"
      >
        <svg lucideSearchX class="size-6" />
      </span>
      <div class="flex flex-col gap-1 min-w-0">
        <h2 class="text-xl/6 font-bold text-strong">No longer on the hiscores</h2>
        <p class="text-base/6">{{ text() }}</p>
      </div>
    </div>
    <player-search onCard label="Their new name" placeholder="Their new name" />
  `,
  host: {
    class: 'grid items-center gap-x-12 gap-y-4 lg:grid-cols-gone-notice px-card py-4 rounded-2xl bg-card',
  },
  imports: [LucideSearchX, PlayerSearch],
})
export class GoneNotice {
  readonly text = input.required<string>();
}
