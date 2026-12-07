import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  decodeEntities,
  playerCountSummary,
  toCatalogDetails,
  formatPlayers,
  formatPlaytime,
  getCatalogDetails,
  getCachedCatalogDetails,
} from '@/services/catalogDetails';
import { fetchThingDetails } from '@/services/bggApi';
import { thingItem } from './helpers/fixtures';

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
    expect(d.description.length).toBeLessThanOrEqual(4001);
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

  it('falls back to cached details when a forced refresh fails', async () => {
    fetchThings.mockResolvedValueOnce([thingItem('13', { name: 'Catan' })]).mockResolvedValueOnce([]);
    await getCatalogDetails('13');
    const res = await getCatalogDetails('13', { force: true });
    expect(res.stale).toBe(true);
    expect(res.value.name).toBe('Catan');
  });
});
