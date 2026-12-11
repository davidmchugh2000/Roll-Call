import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  decodeEntities,
  playerCountSummary,
  toCatalogDetails,
  formatPlayers,
  formatPlaytime,
  formatCountList,
  getCatalogDetails,
  getCachedCatalogDetails,
  isCatalogDetails,
  cleanPlayerPoll,
  CatalogDetailsError,
  FETCH_TIMEOUT_MS,
} from '@/services/catalogDetails';
import { fetchThingDetails } from '@/services/bggApi';
import { thingItem } from './helpers/fixtures';
import type { BGGThingItem } from '@/types/bgg';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/bggApi', () => ({ fetchThingDetails: jest.fn() }));
const fetchThings = fetchThingDetails as jest.MockedFunction<typeof fetchThingDetails>;

describe('decodeEntities', () => {
  it('decodes numeric and named entities', () => {
    expect(decodeEntities('Line one&#10;&#10;&#10;&#10;Line two')).toBe('Line one\n\nLine two');
    expect(decodeEntities('Rock &amp; Roll &mdash; &quot;loud&quot; &#x2764;')).toBe('Rock & Roll — "loud" ❤');
    expect(decodeEntities('&rsquo;tis &hellip;')).toBe('’tis …');
  });

  it('leaves unknown or invalid entities alone', () => {
    expect(decodeEntities('&bogus; &#99999999;')).toBe('&bogus; &#99999999;');
    expect(decodeEntities('&constructor; &toString;')).toBe('&constructor; &toString;');
  });

  it('keeps the case of named entities and shouting forms still decode (review M14)', () => {
    expect(decodeEntities('&Eacute;tienne &eacute;t&eacute; &AMP; &Omega;&omega; &sup2; &there4;')).toBe('Étienne été & Ωω ² ∴');
    expect(decodeEntities('a&nbsp;b')).toBe('a b');
  });
});

describe('expansion links', () => {
  const links = [
    { type: 'boardgameexpansion', id: '4', value: 'Catan: Seafarers' },
    { type: 'boardgameexpansion', id: '5', value: '  ' },
    { type: 'boardgameexpansion', id: '13', value: 'Catan', inbound: true },
  ];
  it('keeps a base game\'s expansions (id and name)', () => {
    expect(toCatalogDetails(thingItem('13', { links })).expansions).toEqual([{ id: '4', name: 'Catan: Seafarers' }]);
  });
  it('keeps none for an expansion, whose inbound link is its base', () => {
    const d = toCatalogDetails(thingItem('4', { type: 'boardgameexpansion', links }));
    expect(d.expansions).toEqual([]);
    expect(d.baseGame).toEqual({ id: '13', name: 'Catan' });
  });
  it('accepts older cached details without the field, rejects a malformed one', () => {
    const d = toCatalogDetails(thingItem('13', { links }));
    const { expansions, ...old } = d;
    expect(expansions).toBeDefined();
    expect(isCatalogDetails(old)).toBe(true);
    expect(isCatalogDetails({ ...d, expansions: [{ id: 4 }] })).toBe(false);
  });
});

describe('playerCountSummary', () => {
  it('finds best and recommended counts, ignoring thin polls', () => {
    expect(
      playerCountSummary([
        { numPlayers: '1', best: 1, recommended: 10, notRecommended: 30 },
        { numPlayers: '2', best: 20, recommended: 30, notRecommended: 5 },
        { numPlayers: '3', best: 50, recommended: 20, notRecommended: 1 },
        { numPlayers: '4', best: 40, recommended: 25, notRecommended: 2 },
        { numPlayers: '5+', best: 1, recommended: 1, notRecommended: 1 },
      ])
    ).toEqual({ bestWith: ['3', '4'], recommendedWith: ['2', '3', '4'] });
  });
});

describe('toCatalogDetails', () => {
  it('maps a BGG thing', () => {
    const d = toCatalogDetails(
      thingItem('174430', {
        name: 'Gloomhaven',
        yearpublished: '2017',
        minplayers: '1',
        maxplayers: '4',
        minplaytime: '60',
        maxplaytime: '120',
        averageweight: '3.91',
        description: 'Vanquish monsters&#10;&#10;with strategic cardplay.',
        links: [
          { type: 'boardgamedesigner', id: '1', value: 'Isaac Childres' },
          { type: 'boardgamecategory', id: '2', value: 'Adventure' },
          { type: 'boardgamemechanic', id: '3', value: 'Hand Management' },
          { type: 'boardgameexpansion', id: '4', value: 'Forgotten Circles' },
        ],
      })
    );
    expect(d).toMatchObject({
      id: '174430',
      name: 'Gloomhaven',
      year: 2017,
      minPlayers: 1,
      maxPlayers: 4,
      weight: 3.91,
      complexity: 'Heavy',
      description: 'Vanquish monsters\n\nwith strategic cardplay.',
      bestWith: ['3'],
      designers: ['Isaac Childres'],
      categories: ['Adventure'],
      mechanics: ['Hand Management'],
      isExpansion: false,
      baseGame: null,
    });
  });

  it('finds the base game of an expansion and handles missing data', () => {
    const d = toCatalogDetails(
      thingItem('9', {
        type: 'boardgameexpansion',
        averageweight: '0',
        yearpublished: '',
        description: 'x'.repeat(5000),
        links: [{ type: 'boardgameexpansion', id: '13', value: 'Catan', inbound: true }],
      })
    );
    expect(d.isExpansion).toBe(true);
    expect(d.baseGame).toEqual({ id: '13', name: 'Catan' });
    expect(d.complexity).toBeNull();
    expect(d.year).toBe(0);
    // Kept whole since review L11 (it was cut at 4,000).
    expect(d.description.length).toBe(5000);
  });
});

describe('formatting', () => {
  it('formats players and play time', () => {
    expect(formatPlayers(1, 4)).toBe('1–4 players');
    expect(formatPlayers(2, 2)).toBe('2 players');
    expect(formatPlayers(1, 1)).toBe('1 player');
    expect(formatPlayers(0, 0)).toBe('Unknown');
    expect(formatPlaytime(60, 120)).toBe('60–120 min');
    expect(formatPlaytime(30, 30)).toBe('30 min');
    expect(formatPlaytime(0, 45)).toBe('45 min');
    expect(formatPlaytime(0, 0)).toBe('Unknown');
  });

  it('joins runs of poll player counts', () => {
    expect(formatCountList(['3', '4'])).toBe('3–4');
    expect(formatCountList(['4'])).toBe('4');
    expect(formatCountList(['1', '2', '3', '5'])).toBe('1–3, 5');
    expect(formatCountList(['5', '2', '3', '3'])).toBe('2–3, 5');
    expect(formatCountList(['3', '4', '8+'])).toBe('3–4, 8+');
    expect(formatCountList([])).toBe('');
  });
});

describe('getCatalogDetails', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    fetchThings.mockReset();
  });

  it('fetches once and then serves from the device cache', async () => {
    fetchThings.mockResolvedValue([thingItem('13', { name: 'Catan' })]);
    expect(await getCachedCatalogDetails('13')).toBeNull();
    const first = await getCatalogDetails('13');
    expect(first.value.name).toBe('Catan');
    expect(first.stale).toBe(false);
    await getCatalogDetails('13');
    expect(fetchThings).toHaveBeenCalledTimes(1);
    expect(fetchThings).toHaveBeenCalledWith(['13']);
    expect((await getCachedCatalogDetails('13'))?.name).toBe('Catan');
  });

  it('fails when BGG returns nothing and nothing is cached', async () => {
    fetchThings.mockResolvedValue([]);
    await expect(getCatalogDetails('13')).rejects.toThrow(/BGG/);
  });

  it('fetches again when the cached details predate the expansions list (a base game showed none)', async () => {
    fetchThings.mockResolvedValue([
      thingItem('233078', { name: 'Twilight Imperium', links: [{ type: 'boardgameexpansion', id: '315895', value: 'Prophecy of Kings' }] }),
    ]);
    await getCatalogDetails('233078');
    // Make the saved copy look like one from before expansions were kept.
    const key = (await AsyncStorage.getAllKeys()).find((k) => k.includes('bggThing/v1') && k.includes('233078'))!;
    const raw = (await AsyncStorage.getItem(key))!;
    await AsyncStorage.setItem(key, raw.replace(/,"expansions":\[[^\]]*\]/, ''));
    expect((await getCachedCatalogDetails('233078'))?.expansions).toBeUndefined();
    const res = await getCatalogDetails('233078');
    expect(fetchThings).toHaveBeenCalledTimes(2);
    expect(res.value.expansions).toEqual([{ id: '315895', name: 'Prophecy of Kings' }]);
    await getCatalogDetails('233078');
    expect(fetchThings).toHaveBeenCalledTimes(2); // fresh again, so served from the cache
  });

  it('falls back to cached details when a forced refresh fails', async () => {
    fetchThings.mockResolvedValueOnce([thingItem('13', { name: 'Catan' })]).mockResolvedValueOnce([]);
    await getCatalogDetails('13');
    const res = await getCatalogDetails('13', { force: true });
    expect(res.stale).toBe(true);
    expect(res.value.name).toBe('Catan');
  });
});

describe('toCatalogDetails with odd data', () => {
  it('copes with missing fields', () => {
    const odd = {
      id: '5',
      type: 'boardgame',
      name: undefined,
      description: undefined,
      links: undefined,
      playerPollData: undefined,
      image: undefined,
      thumbnail: undefined,
      yearpublished: undefined,
      minplayers: 'x',
      maxplayers: '-3',
      minplaytime: undefined,
      maxplaytime: undefined,
      averageweight: 'NaN',
    } as unknown as Parameters<typeof toCatalogDetails>[0];
    expect(toCatalogDetails(odd)).toMatchObject({
      id: '5',
      name: '',
      description: '',
      image: '',
      thumbnail: '',
      year: 0,
      minPlayers: 0,
      maxPlayers: 0,
      weight: 0,
      complexity: null,
      designers: [],
      bestWith: [],
      baseGame: null,
    });
  });

  it('puts backwards ranges the right way round', () => {
    const d = toCatalogDetails(thingItem('5', { minplayers: '6', maxplayers: '2', minplaytime: '90', maxplaytime: '30' }));
    expect([d.minPlayers, d.maxPlayers, d.minPlaytime, d.maxPlaytime]).toEqual([2, 6, 30, 90]);
  });

  it('uses the first name when BGG gives several', () => {
    expect(toCatalogDetails(thingItem('5', { name: ['A', 'B'] })).name).toBe('A');
  });
});

describe('isCatalogDetails', () => {
  it('accepts real details and rejects other shapes', () => {
    const good = toCatalogDetails(thingItem('5'));
    expect(isCatalogDetails(good)).toBe(true);
    for (const bad of [null, 'x', [], {}, { ...good, bestWith: null }, { ...good, year: '2020' }, { ...good, name: 5 }, { ...good, playerPollData: 'x' }]) {
      expect(isCatalogDetails(bad)).toBe(false);
    }
  });

  it('accepts details cached before the raw poll was kept', () => {
    const { playerPollData: _poll, ...old } = toCatalogDetails(thingItem('5'));
    expect(isCatalogDetails(old)).toBe(true);
  });
});

describe('raw player poll in details', () => {
  it('keeps the vote counts for the player count bars', () => {
    const d = toCatalogDetails(
      thingItem('266192', {
        playerPollData: [
          { numPlayers: '1', best: 120, recommended: 640, notRecommended: 400 },
          { numPlayers: '3', best: 1240, recommended: 600, notRecommended: 60 },
        ],
      })
    );
    expect(d.playerPollData).toEqual([
      { numPlayers: '1', best: 120, recommended: 640, notRecommended: 400 },
      { numPlayers: '3', best: 1240, recommended: 600, notRecommended: 60 },
    ]);
    expect(d.bestWith).toEqual(['3']);
  });

  it('drops broken entries and copes with no poll', () => {
    const broken = [
      { numPlayers: ' 2 ', best: 5, recommended: 1.7, notRecommended: 0 },
      { numPlayers: '', best: 1, recommended: 1, notRecommended: 1 },
      { numPlayers: '3', best: -1, recommended: 1, notRecommended: 1 },
      { numPlayers: '4', best: NaN, recommended: 1, notRecommended: 1 },
      { numPlayers: '5', best: '3', recommended: 1, notRecommended: 1 },
      null,
    ] as unknown as BGGThingItem['playerPollData'];
    expect(cleanPlayerPoll(broken)).toEqual([{ numPlayers: '2', best: 5, recommended: 1, notRecommended: 0 }]);
    expect(cleanPlayerPoll(undefined)).toEqual([]);
    expect(toCatalogDetails(thingItem('5', { playerPollData: undefined as unknown as BGGThingItem['playerPollData'] })).playerPollData).toEqual([]);
  });
});

describe('getCatalogDetails failures', () => {
  const keys = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.includes('bggThing'));
  const kindOf = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return (e as CatalogDetailsError).kind;
    }
    return 'resolved';
  };

  beforeEach(async () => {
    await AsyncStorage.clear();
    fetchThings.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('rejects ids that are not BGG ids without calling BGG', async () => {
    for (const id of ['', 'abc', '13,14', '13&type=x', '1/2', '1.5']) {
      expect(await kindOf(getCatalogDetails(id))).toBe('invalid');
      expect(await getCachedCatalogDetails(id)).toBeNull();
    }
    expect(fetchThings).not.toHaveBeenCalled();
  });

  it('fails and caches nothing when BGG returns no items', async () => {
    fetchThings.mockResolvedValue([]);
    expect(await kindOf(getCatalogDetails('13'))).toBe('failed');
    expect(await keys()).toEqual([]);
  });

  it('fails and caches nothing when the client throws', async () => {
    fetchThings.mockRejectedValue(new Error('boom'));
    expect(await kindOf(getCatalogDetails('13'))).toBe('failed');
    expect(await keys()).toEqual([]);
  });

  it('ignores an item for a different game', async () => {
    fetchThings.mockResolvedValue([thingItem('99', { name: 'Other' })]);
    expect(await kindOf(getCatalogDetails('13'))).toBe('failed');
    expect(await keys()).toEqual([]);
  });

  it('picks the right item out of several', async () => {
    fetchThings.mockResolvedValue([thingItem('99', { name: 'Other' }), thingItem('13', { name: 'Catan' })]);
    expect((await getCatalogDetails('13')).value.name).toBe('Catan');
  });

  it('does not cache an item with no name', async () => {
    fetchThings.mockResolvedValue([thingItem('13', { name: '' })]);
    expect(await kindOf(getCatalogDetails('13'))).toBe('failed');
    expect(await keys()).toEqual([]);
  });

  it('gives up after the timeout, caches nothing, and ignores a late answer', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    let finish: (v: ReturnType<typeof thingItem>[]) => void = () => undefined;
    fetchThings.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const result = kindOf(getCatalogDetails('13'));
    await jest.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS + 1);
    expect(await result).toBe('timeout');
    finish([thingItem('13', { name: 'Late' })]);
    await jest.advanceTimersByTimeAsync(10);
    expect(await keys()).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('serves stale details when a refresh times out or fails, and keeps them', async () => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['nextTick'] });
    fetchThings.mockResolvedValueOnce([thingItem('13', { name: 'Catan' })]);
    await getCatalogDetails('13');
    fetchThings.mockReturnValue(new Promise(() => undefined));
    const forced = getCatalogDetails('13', { force: true });
    await jest.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS + 1);
    expect(await forced).toMatchObject({ stale: true, value: { name: 'Catan' } });
    fetchThings.mockResolvedValue([]);
    expect(await getCatalogDetails('13', { force: true })).toMatchObject({ stale: true, value: { name: 'Catan' } });
  });

  it('ignores corrupt cached details and fetches again', async () => {
    await AsyncStorage.setItem('@rfg/cache/bggThing/v1/13', JSON.stringify({ savedAt: Date.now(), value: { name: 5 } }));
    expect(await getCachedCatalogDetails('13')).toBeNull();
    fetchThings.mockResolvedValue([thingItem('13', { name: 'Catan' })]);
    const res = await getCatalogDetails('13');
    expect(res.value.name).toBe('Catan');
    expect(fetchThings).toHaveBeenCalledTimes(1);
  });
});
