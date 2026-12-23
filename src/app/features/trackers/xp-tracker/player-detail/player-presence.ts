import { Player } from '@osrs-tracker/models';

/**
 * The checks are a day apart, so a streak this old holds a second missed one. The first alone says little: the hiscores
 * miss a player now and then (`docs/decisions.md`).
 */
const SECOND_MISS = 25 * 60 * 60 * 1000;

/** The API's live preview of a player it doesn't store has no tracked offsets, active or paused */
export function isStored(player: Player): boolean {
  return !!(player.scrapingOffsets?.length || player.pausedScrapingOffsets?.length);
}

/**
 * A stored player who left the hiscores: missing from at least two daily checks, or from so many that the API paused
 * them. Any lookup that finds them again clears both.
 */
export function isGone(player: Player, now: number = Date.now()): boolean {
  if (!isStored(player)) return false;
  if (!player.scrapingOffsets?.length) return true;
  const since = player.hiscoreNotFoundSince;
  return !!since && now - new Date(since).getTime() > SECOND_MISS;
}
