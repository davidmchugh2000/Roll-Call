import { parseCollection, parseThings, complexityLabel } from './xmlParser';
import type { GameEntry, BGGCollectionItem, BGGThingItem } from '@/types/bgg';
import { BGG_API_TOKEN } from '@/secrets';

const BASE_URL = 'https://boardgamegeek.com/xmlapi2';
const BATCH_SIZE = 20;
const MAX_RETRIES = 8;
const RETRY_DELAY_MS = 4000;

async function fetchBGG(url: string): Promise<string> {
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${BGG_API_TOKEN}`,
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let response: Response;
  try {
    response = await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  const trimmed = text.trimStart();
  if (trimmed.toLowerCase().startsWith('<!doctype') || trimmed.startsWith('<html')) {
    throw new Error(`BGG returned HTML (status ${response.status}) — possibly Cloudflare blocked`);
  }
  if (response.status === 401) {
    throw new Error('BGG authentication failed — check your BGG token');
  }
  if (/<errors>/i.test(text)) {
    const match = text.match(/<message>([^<]+)<\/message>/i);
    throw new Error(match ? match[1] : 'BGG returned an error');
  }
  return text;
}

async function fetchWithRetry(url: string, retries = MAX_RETRIES): Promise<string> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const xml = await fetchBGG(url);
    if (xml.includes('Your request for this collection has been accepted')) {
      if (attempt < retries) {
        await delay(RETRY_DELAY_MS);
        continue;
      }
      throw new Error('BGG collection still queued after max retries');
    }
    return xml;
  }
  throw new Error('BGG fetch failed after max retries');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchCollection(username: string): Promise<BGGCollectionItem[]> {
  const url = `${BASE_URL}/collection?username=${encodeURIComponent(username)}&excludesubtype=boardgameexpansion&stats=1`;
  const xml = await fetchWithRetry(url);
  return parseCollection(xml).filter((item) => item.own);
}

export async function fetchExpansions(username: string): Promise<BGGCollectionItem[]> {
  const url = `${BASE_URL}/collection?username=${encodeURIComponent(username)}&subtype=boardgameexpansion&stats=1`;
  const xml = await fetchWithRetry(url);
  return parseCollection(xml).filter((item) => item.own);
}

export async function fetchThingDetails(ids: string[]): Promise<BGGThingItem[]> {
  const results: BGGThingItem[] = [];

  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batch = ids.slice(i, i + BATCH_SIZE);
    const url = `${BASE_URL}/thing?id=${batch.join(',')}&stats=1`;
    try {
      const xml = await fetchWithRetry(url);
      results.push(...parseThings(xml));
    } catch (err) {
      console.warn('[BGG] /thing fetch failed:', err instanceof Error ? err.message : err);
    }

    if (i + BATCH_SIZE < ids.length) {
      await delay(500);
    }
  }

  return results;
}

export async function searchGames(query: string): Promise<{ id: string; name: string; year: string }[]> {
  const url = `${BASE_URL}/search?query=${encodeURIComponent(query)}&type=boardgame,boardgameexpansion&exact=0`;
  const xml = await fetchWithRetry(url);

  const { XMLParser } = await import('fast-xml-parser');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '_',
    isArray: (name) => name === 'item',
  });
  const parsed = parser.parse(xml);
  const items = parsed?.items?.item ?? [];

  return items.slice(0, 20).map((item: any) => ({
    id: String(item._id ?? ''),
    name: String(item.name?._value ?? item.name ?? ''),
    year: String(item.yearpublished?._value ?? ''),
  }));
}

export function mergeCollectionWithDetails(
  collectionItems: BGGCollectionItem[],
  thingItems: BGGThingItem[],
  source: GameEntry['source'],
  friendUsername?: string,
  existingEntries?: Map<string, GameEntry>
): GameEntry[] {
  const thingMap = new Map(thingItems.map((t) => [t.id, t]));

  return collectionItems.map((col): GameEntry => {
    const thing = thingMap.get(col.objectid);
    const existing = existingEntries?.get(col.objectid);

    const isExpansion = col.subtype === 'boardgameexpansion';

    const minPlayers = parseInt(col.minplayers || thing?.minplayers || '1', 10);
    const maxPlayers = parseInt(col.maxplayers || thing?.maxplayers || '1', 10);
    const minPlaytime = parseInt(col.minplaytime || thing?.minplaytime || '0', 10);
    const maxPlaytime = parseInt(col.maxplaytime || thing?.maxplaytime || '0', 10);
    const avgWeight = parseFloat(
      thing?.averageweight || col.averageweight || '0'
    );

    const parentLink = thing?.links.find(
      (l) => l.type === 'boardgameexpansion' && l.inbound
    );
    const expansionLinks = thing?.links
      .filter((l) => l.type === 'boardgameexpansion' && !l.inbound)
      .map((l) => l.id) ?? [];

    return {
      bggId: col.objectid,
      title: col.name || String(thing?.name ?? ''),
      thumbnail: col.thumbnail || thing?.thumbnail || '',
      image: col.image || thing?.image || '',
      minPlayers: isNaN(minPlayers) ? 1 : minPlayers,
      maxPlayers: isNaN(maxPlayers) ? 1 : maxPlayers,
      minPlaytime: isNaN(minPlaytime) ? 0 : minPlaytime,
      maxPlaytime: isNaN(maxPlaytime) ? 0 : maxPlaytime,
      averageWeight: isNaN(avgWeight) ? 0 : avgWeight,
      complexityLabel: complexityLabel(isNaN(avgWeight) ? 0 : avgWeight),
      playerPollData: thing?.playerPollData ?? [],
      yearPublished: parseInt(col.yearpublished || thing?.yearpublished || '0', 10),
      description: thing?.description ?? '',
      isExpansion,
      parentGameId: parentLink?.id,
      parentGameTitle: parentLink?.value,
      expansionIds: expansionLinks,
      mechanisms: thing?.links.filter((l) => l.type === 'boardgamemechanic').map((l) => l.value) ?? [],
      enabled: existing?.enabled ?? true,
      source,
      friendUsername,
    };
  });
}
