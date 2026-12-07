/**
 * The player count card on the game page: one chip per player count, filled
 * when BGG voters call it best, outlined when they recommend it, faded when
 * they don't (or too few voted).
 *
 * Works from either the raw "suggested number of players" poll (collection
 * games) or the best/recommended lists kept with catalog details. The rules
 * are playerCountSummary's: counts with under 5 votes are ignored.
 */
import { formatCountList, playerCountSummary } from './catalogDetails';
import type { PlayerPollEntry } from '@/types/bgg';

export type CountChipState = 'best' | 'good' | 'faded';
export type CountChip = { label: string; state: CountChipState };

export type PlayerCountCardModel = {
  /** e.g. "Best 4, 6 or 8"; '' when there is no usable poll. */
  bestText: string;
  chips: CountChip[];
  /** False for custom games and games nobody voted on: every chip is outlined, no legend. */
  hasPoll: boolean;
  /** One sentence for screen readers, e.g. "2 to 8 players. Best with 4, 6 or 8. Recommended with 3 to 8." */
  accessibilityLabel: string;
};

/** Above this many counts the box range is cut short with an "N+" chip (party games say 4–99). */
export const MAX_RANGE_CHIPS = 10;

export type PlayerCountInput = {
  minPlayers: number;
  maxPlayers: number;
  /** Raw poll; when it has entries it wins over the lists. */
  poll?: PlayerPollEntry[] | null;
  bestWith?: string[] | null;
  recommendedWith?: string[] | null;
};

/** "4, 6, 8" -> "4, 6 or 8"; "3–4" stays as it is. */
export function formatBestList(counts: string[]): string {
  const parts = formatCountList(counts).split(', ').filter(Boolean);
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`;
}

/** Sort key: "8+" goes just after 8. Anything else unknown goes last. */
function sortKey(label: string): number {
  const m = /^(\d+)(\+)?$/.exec(label);
  if (!m) return Number.MAX_SAFE_INTEGER;
  return Number(m[1]) + (m[2] ? 0.5 : 0);
}

const clean = (list: string[] | null | undefined) => (list ?? []).map((c) => String(c).trim()).filter(Boolean);

export function playerCountCard(input: PlayerCountInput): PlayerCountCardModel | null {
  const poll = Array.isArray(input.poll) ? input.poll.filter(Boolean) : [];
  const lists = poll.length ? playerCountSummary(poll) : { bestWith: clean(input.bestWith), recommendedWith: clean(input.recommendedWith) };
  const best = new Set(clean(lists.bestWith));
  const good = new Set(clean(lists.recommendedWith));
  const hasPoll = best.size > 0 || good.size > 0;

  let min = Math.max(0, Math.floor(input.minPlayers || 0));
  let max = Math.max(0, Math.floor(input.maxPlayers || 0));
  if (min > 0 && max === 0) max = min;
  if (min === 0 && max > 0) min = 1;
  if (min > max) [min, max] = [max, min];

  const state = (label: string): CountChipState => (!hasPoll ? 'good' : best.has(label) ? 'best' : good.has(label) ? 'good' : 'faded');

  const chips: CountChip[] = [];
  const seen = new Set<string>();
  const add = (label: string, s: CountChipState = state(label)) => {
    if (seen.has(label)) return;
    seen.add(label);
    chips.push({ label, state: s });
  };

  let cutAt = Infinity;
  if (min > 0) {
    const last = max - min + 1 > MAX_RANGE_CHIPS ? min + MAX_RANGE_CHIPS - 2 : max;
    for (let n = min; n <= last; n++) add(String(n));
    if (last < max) {
      cutAt = last + 1;
      // One chip for the rest of the range, as good as its best count.
      const rest = [...best, ...good].filter((c) => sortKey(c) >= cutAt);
      const restState: CountChipState = !hasPoll
        ? 'good'
        : rest.some((c) => best.has(c))
          ? 'best'
          : rest.length
            ? 'good'
            : 'faded';
      add(`${cutAt}+`, restState);
    }
  }
  // Counts outside the box (BGG's "8+", or a box with no range) only when voters like them.
  for (const c of [...best, ...good]) {
    if (sortKey(c) >= cutAt) continue;
    add(c);
  }
  if (!chips.length) return null;
  chips.sort((a, b) => sortKey(a.label) - sortKey(b.label));

  const bestText = hasPoll && best.size ? `Best ${formatBestList([...best])}` : '';
  const said = (s: string) => s.replace(/–/g, ' to ');
  const range = min > 0 ? (min === max ? `${min} ${min === 1 ? 'player' : 'players'}` : `${min} to ${max} players`) : 'Players';
  const a11y = [
    `${range}.`,
    best.size ? `Best with ${said(formatBestList([...best]))}.` : '',
    hasPoll && good.size ? `Recommended with ${said(formatBestList([...good]))}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return { bestText, chips, hasPoll, accessibilityLabel: a11y };
}

/** The legend under the chips; only meaningful when there is a poll. */
export const PLAYER_COUNT_LEGEND = 'Filled = best · outlined = good · faded = not recommended';
