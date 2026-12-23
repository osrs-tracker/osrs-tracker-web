import { Player, PlayerStatus, PlayerType } from '@osrs-tracker/models';
import { describe, expect, it } from 'vitest';
import { isGone } from './player-presence';

const NOW = Date.UTC(2026, 9, 8, 12);

const player = (extra: Partial<Player> = {}): Player => ({
  username: 'zezima',
  combatLevel: 126,
  type: PlayerType.Normal,
  status: PlayerStatus.Default,
  diedAsHardcore: false,
  lastModified: new Date(NOW),
  scrapingOffsets: [0],
  ...extra,
});

/** As the API sends it: a string, whatever the type says */
const since = (iso: string): Partial<Player> => ({ hiscoreNotFoundSince: iso as unknown as Date });

describe('isGone', () => {
  it.each([
    ['missing for over 25 hours', player(since('2026-10-07T10:59:00.000Z')), true],
    ['missed by one check', player(since('2026-10-07T11:01:00.000Z')), false],
    ['paused', player({ scrapingOffsets: [], pausedScrapingOffsets: [0] }), true],
    ['paused at one tracking time, checked at another', player({ pausedScrapingOffsets: [2] }), false],
    ['on the hiscores, or an API without the field', player(), false],
    ['not stored', player({ scrapingOffsets: [], ...since('2026-10-01T00:00:00.000Z') }), false],
  ])('%s', (_, stored, gone) => {
    expect(isGone(stored, NOW)).toBe(gone);
  });
});
