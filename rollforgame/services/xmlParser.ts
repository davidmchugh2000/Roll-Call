import { XMLParser } from 'fast-xml-parser';
import type {
  BGGCollectionItem,
  BGGThingItem,
  BGGLink,
  PlayerPollEntry,
  ComplexityLabel,
} from '@/types/bgg';
import { decodeEntityRefs } from './htmlEntities';

// parseTagValue: false keeps element text as written: with it on, a title
// like "007" read as the number 7 and "1e5" as 100000. Attributes were
// strings already; numbers are parsed where they are used.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '_',
  parseTagValue: false,
  isArray: (name) =>
    ['item', 'name', 'link', 'poll', 'result', 'results'].includes(name),
});

/**
 * Decodes titles at parse time and on cache load. BGG double-encodes some
 * titles (&amp;apos;, &amp;#039;), so &amp; is undone first; then every
 * numeric and named entity (&eacute;, &#233;) via the shared table.
 */
export function decodeHtml(str: string): string {
  return decodeEntityRefs(str.replace(/&amp;/g, '&'));
}

/**
 * Where each complexity label starts (BGG weight). The Roll chips, the badges
 * and the game page's Complexity chart all split here, so they always agree.
 */
export const COMPLEXITY_CUTOFFS: readonly { label: ComplexityLabel; from: number }[] = [
  { label: 'Light', from: 1 },
  { label: 'Medium Light', from: 2.0 },
  { label: 'Medium', from: 2.5 },
  { label: 'Medium Heavy', from: 3.1 },
  { label: 'Heavy', from: 3.8 },
];

export function complexityLabel(weight: number): ComplexityLabel {
  // A missing or non-numeric weight is unknown, not Heavy (every check below fails for NaN).
  if (!Number.isFinite(weight)) return 'Light';
  let label: ComplexityLabel = 'Light';
  for (const c of COMPLEXITY_CUTOFFS) if (weight >= c.from) label = c.label;
  return label;
}

export function parseCollection(xml: string): BGGCollectionItem[] {
  const parsed = parser.parse(xml);
  const items = parsed?.items?.item;
  if (!items || !Array.isArray(items)) return [];

  return items.map((item: any): BGGCollectionItem => {
    const nameEl = Array.isArray(item.name) ? item.name[0] : item.name;
    return {
    objectid: String(item._objectid ?? ''),
    subtype: String(item._subtype ?? 'boardgame'),
    name: decodeHtml(String(nameEl?.['#text'] ?? nameEl ?? '')),
    yearpublished: String(item.yearpublished ?? '0'),
    thumbnail: String(item.thumbnail ?? ''),
    image: String(item.image ?? ''),
    // Left blank when BGG doesn't say, so callers can tell that from 1 player.
    minplayers: String(item.stats?._minplayers ?? item.minplayers ?? ''),
    maxplayers: String(item.stats?._maxplayers ?? item.maxplayers ?? ''),
    minplaytime: String(item.stats?._minplaytime ?? item.minplaytime ?? '0'),
    maxplaytime: String(item.stats?._maxplaytime ?? item.maxplaytime ?? '0'),
    averageweight: String(
      item.stats?.rating?.averageweight?._value ??
      item.stats?.rating?.averageweight ??
      '0'
    ),
    own: item.status?._own === '1' || item.status?._own === 1,
    wishlist: item.status?._wishlist === '1' || item.status?._wishlist === 1,
    wishlistpriority: Number.parseInt(String(item.status?._wishlistpriority ?? '0'), 10) || 0,
    rating: String(item.stats?.rating?._value ?? 'N/A'),
    average: String(item.stats?.rating?.average?._value ?? ''),
    usersrated: String(item.stats?.rating?.usersrated?._value ?? ''),
    rank: boardGameRank(item.stats?.rating?.ranks?.rank),
    };
  });
}

/** The overall "Board Game Rank" among BGG's rank rows (one or several); undefined for "Not Ranked". */
function boardGameRank(ranks: any): number | undefined {
  const row = [ranks].flat().find((r: any) => r?._name === 'boardgame');
  const n = Number(row?._value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** A BGG rating string ("7.5", "N/A", "0") as a number from 1 to 10, or undefined. */
export function parseRating(v: string | undefined): number | undefined {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) && n >= 1 && n <= 10 ? n : undefined;
}

/** A count of BGG ratings; undefined when missing or zero. */
export function parseRatingCount(v: string | undefined): number | undefined {
  const n = parseInt(v ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** A BGG rating for display, one decimal: 7.86 -> "7.9". Null when there is none. */
export function formatRating(rating: number | undefined): string | null {
  return rating !== undefined && Number.isFinite(rating) && rating >= 1 && rating <= 10 ? rating.toFixed(1) : null;
}

/** Your own BGG rating for display, whole numbers plain: 8 -> "8", 7.5 -> "7.5". */
export function ownRating(rating: number): string {
  return String(Math.round(rating * 10) / 10);
}

export type PlaysPage = {
  /** Plays on all pages; 0 when BGG doesn't say. */
  total: number;
  plays: { id: string; date: string; quantity: number; incomplete: boolean; gameId: string }[];
};

/** A page of /plays, or null when the answer isn't one. */
export function parsePlaysPage(xml: string): PlaysPage | null {
  const root = parser.parse(xml)?.plays;
  if (root === undefined) return null;
  const rows: any[] = [root.play ?? []].flat();
  return {
    total: parseInt(root._total ?? '', 10) || 0,
    plays: rows.map((p, i) => {
      const item = p.item?.[0];
      const quantity = parseInt(p._quantity ?? '', 10);
      return {
        id: String(p._id ?? `${root._page}/${i}`),
        date: String(p._date ?? ''),
        quantity: Number.isFinite(quantity) ? Math.min(Math.max(quantity, 0), 10_000) : 1,
        incomplete: p._incomplete === '1',
        gameId: (item?._objecttype ?? 'thing') === 'thing' ? String(item?._objectid ?? '') : '',
      };
    }),
  };
}

export function parseThings(xml: string): BGGThingItem[] {
  const parsed = parser.parse(xml);
  const items = parsed?.items?.item;
  if (!items || !Array.isArray(items)) return [];

  return items.map((item: any): BGGThingItem => {
    const links: BGGLink[] = (item.link ?? []).map((l: any): BGGLink => ({
      type: String(l._type ?? ''),
      id: String(l._id ?? ''),
      // Mechanic and base-game names are shown as they are, so decode here.
      value: decodeHtml(String(l._value ?? '')),
      inbound: l._inbound === 'true',
    }));

    const playerPollData = parsePlayerPoll(item);

    const names: string[] = (item.name ?? []).map((n: any) =>
      String(n._value ?? n ?? '')
    );
    const primaryName = decodeHtml(
      (item.name ?? []).find((n: any) => n._type === 'primary')?._value ??
      names[0] ??
      ''
    );

    return {
      id: String(item._id ?? ''),
      type: String(item._type ?? 'boardgame'),
      thumbnail: String(item.thumbnail ?? ''),
      image: String(item.image ?? ''),
      name: primaryName,
      yearpublished: String(item.yearpublished?._value ?? item.yearpublished ?? '0'),
      minplayers: String(item.minplayers?._value ?? item.minplayers ?? '1'),
      maxplayers: String(item.maxplayers?._value ?? item.maxplayers ?? '1'),
      minplaytime: String(item.minplaytime?._value ?? item.minplaytime ?? '0'),
      maxplaytime: String(item.maxplaytime?._value ?? item.maxplaytime ?? '0'),
      description: String(item.description ?? ''),
      averageweight: String(
        item.statistics?.ratings?.averageweight?._value ??
        item.statistics?.ratings?.averageweight ??
        '0'
      ),
      average: String(item.statistics?.ratings?.average?._value ?? item.statistics?.ratings?.average ?? ''),
      usersrated: String(item.statistics?.ratings?.usersrated?._value ?? item.statistics?.ratings?.usersrated ?? ''),
      playerPollData,
      links,
    };
  });
}

function parsePlayerPoll(item: any): PlayerPollEntry[] {
  const polls: any[] = item.poll ?? [];
  const playerCountPoll = polls.find(
    (p: any) => p._name === 'suggested_numplayers'
  );
  if (!playerCountPoll) return [];

  const resultGroups: any[] = playerCountPoll.results ?? [];
  return resultGroups.map((group: any): PlayerPollEntry => {
    const results: any[] = group.result ?? [];
    const getVotes = (value: string) =>
      parseInt(
        results.find((r: any) => r._value === value)?._numvotes ?? '0',
        10
      );
    return {
      numPlayers: String(group._numplayers ?? ''),
      best: getVotes('Best'),
      recommended: getVotes('Recommended'),
      notRecommended: getVotes('Not Recommended'),
    };
  });
}
