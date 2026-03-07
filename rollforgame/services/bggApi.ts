import { NativeModules } from 'react-native';
import Constants from 'expo-constants';
import { parseCollection, parseThings, complexityLabel } from './xmlParser';
import type { GameEntry, BGGCollectionItem, BGGThingItem } from '@/types/bgg';

const BASE_URL = 'https://boardgamegeek.com/xmlapi2';

// In dev, route /thing through the local proxy (bgg-proxy.js) to bypass Cloudflare TLS blocking.
// Works on both simulator and real device / Expo Go by finding the Mac's LAN IP.
function getDevHost(): string {
  const debuggerHost =
    (Constants.manifest as any)?.debuggerHost ||
    (Constants.expoGoConfig as any)?.debuggerHost ||
    (Constants.manifest2 as any)?.extra?.expoGo?.debuggerHost;
  if (debuggerHost) {
    return debuggerHost.split(':')[0];
  }
  const scriptURL: string = NativeModules?.SourceCode?.scriptURL ?? '';
  const match = scriptURL.match(/^(?:https?|exp):\/\/([^:/]+)/);
  return match?.[1] ?? 'localhost';
}

const THING_BASE_URL = __DEV__ ? `http://${getDevHost()}:3001/xmlapi2` : BASE_URL;
const BATCH_SIZE = 20;
const MAX_RETRIES = 8;
const RETRY_DELAY_MS = 4000;

let _sessionCookie: string | null = null;

export async function loginBGG(username: string, password: string): Promise<void> {
  const response = await fetch('https://boardgamegeek.com/login/api/v1', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'https://boardgamegeek.com',
      'Referer': 'https://boardgamegeek.com/login',
    },
    body: JSON.stringify({ credentials: { username, password } }),
  });
  if (!response.ok) {
    throw new Error(`BGG login failed (${response.status}) — check your username and password`);
  }
  // Extract specific cookies by name using regex (Set-Cookie dates contain commas, can't simple-split)
  const setCookie = response.headers.get('set-cookie') ?? '';
  const extract = (name: string) => {
    const m = setCookie.match(new RegExp(`(?:^|,\\s*)${name}=([^;,\\s]+)`));
    return m ? `${name}=${m[1]}` : null;
  };
  _sessionCookie = ['bggusername', 'bggpassword', 'SessionID']
    .map(extract).filter(Boolean).join('; ');
}

export function setCredentials(_username: string, _password: string) {
  // No-op: credentials are managed via loginBGG session cookies
}

async function fetchBGG(url: string): Promise<string> {
  const headers: Record<string, string> = {};
  if (_sessionCookie) headers['Cookie'] = _sessionCookie;
  // Use a short timeout for local proxy calls so a dead proxy fails fast
  const timeoutMs = url.includes('localhost') || url.match(/https?:\/\/192\./) ? 15000 : 30000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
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
    throw new Error('BGG authentication failed — enter your password in Settings and save');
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
    const url = `${THING_BASE_URL}/thing?id=${batch.join(',')}&stats=1`;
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
      enabled: existing?.enabled ?? true,
      source,
      friendUsername,
    };
  });
}
