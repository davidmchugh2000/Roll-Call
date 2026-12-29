import React from 'react';
import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import GameScreen from '@/app/game/[id]';
import { DealsSection } from '@/components/DealsSection';
import { resetPriceMemoryCache, PRICE_MEMORY_KEY } from '@/services/priceMemory';
import { deviceRegion, regionForCountry, type RawItem } from '@/services/prices';
import { useCollectionStore } from '@/stores/collectionStore';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { game } from './helpers/fixtures';
import { brassItems, castlesItems, castlesSearch, hit, item, offer, response, search } from './helpers/editionsFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/prices', () => {
  const actual = jest.requireActual('@/services/prices');
  return { ...actual, deviceRegion: jest.fn(() => actual.regionForCountry('US')) };
});
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/services/catalogDetails', () => ({
  ...jest.requireActual('@/services/catalogDetails'),
  getCatalogDetails: () => new Promise(() => undefined),
  getCachedCatalogDetails: async () => null,
}));

type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
  update(el: React.ReactElement): void;
  unmount(): void;
};
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: ReactTestRenderer;
const mount = (el: React.ReactElement) =>
  act(async () => {
    tree = create(el);
  });
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function text(): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}
const textIn = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(textIn).join(''));

/** Pressable chips, once each, as "Deluxe · $176", with * on the selected one. */
const chipNodes = () => tree.root.findAll((n) => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function' && !!n.props.hitSlop);
const chips = () => [...new Set(chipNodes().map((n) => `${textIn(n)}${n.props.accessibilityState.selected ? '*' : ''}`))];
const press = (label: string) =>
  act(async () => {
    const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textIn(n).includes(label));
    if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
    hits[hits.length - 1].props.onPress();
  });
/** Big price of each deal row, in order. */
const deals = () => [
  ...new Set(
    tree.root
      .findAll((n) => n.props.accessibilityRole === 'link' && String(n.props.accessibilityLabel).startsWith('Store'))
      .map((n) => (n.props.accessibilityLabel as string).split(', ')[1])
  ),
];

/** What boardgameprices.com sends, by BGG id, by search text and by item id. */
let shelves: Record<string, RawItem[]>;
let searches: Record<string, unknown>;
let byItem: RawItem[];
/** Resolved before a search answers, by search text. */
let gates: Record<string, Promise<void>>;
const fetchMock = jest.fn(async (url: string) => {
  const q = new URL(url).searchParams;
  const body = (value: unknown) => ({ ok: true, status: 200, json: async () => value });
  if (url.includes('/api/search')) {
    const wanted = q.get('search')!;
    await gates[wanted];
    return body(searches[wanted] ?? search([]));
  }
  const ids = q.get('id')?.split(',').map(Number);
  return body(response(ids ? byItem.filter((i) => ids.includes(i.id)) : shelves[q.get('eid')!] ?? []));
});
const realFetch = globalThis.fetch;

const brass = <DealsSection bggId="224517" name="Brass: Birmingham" />;
const castles = <DealsSection bggId="84876" name="The Castles of Burgundy" />;

beforeEach(async () => {
  await AsyncStorage.clear();
  resetPriceMemoryCache();
  fetchMock.mockClear();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  (deviceRegion as jest.Mock).mockImplementation(() => regionForCountry('US'));
  shelves = { '224517': brassItems(), '84876': [castlesItems()[0]], '363622': castlesItems().slice(2, 4) };
  searches = { 'The Castles of Burgundy edition': castlesSearch() };
  byItem = castlesItems();
  gates = {};
  mockParams = {};
  useOwnPricesStore.setState({ prices: {}, loaded: true } as never);
  useSettingsStore.setState({ dealsLocalOnly: true, dealPriceMode: 'withShipping' });
  useCollectionStore.setState({ games: [] });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

describe('edition chips', () => {
  it('shows a chip per edition, and picking one lists its deals', async () => {
    await mount(brass);
    await flush();
    expect(chips()).toEqual(['Standard · $63*', 'Deluxe · $176']);
    expect(deals()).toEqual(['$63.20', '$71.50']);
    await press('Deluxe · $176');
    expect(chips()).toEqual(['Standard · $63', 'Deluxe · $176*']);
    expect(deals()).toEqual(['$176.44']);
    await press('Standard · $63');
    expect(deals()).toEqual(['$63.20', '$71.50']);
  });

  it('are labelled radios with room for a finger', async () => {
    await mount(brass);
    await flush();
    const deluxe = chipNodes().find((n) => textIn(n).startsWith('Deluxe'))!;
    expect(deluxe.props.accessibilityLabel).toBe('Deluxe, $176');
    expect(deluxe.props.accessibilityState).toMatchObject({ selected: false, checked: false });
    const style = Object.assign({}, ...[deluxe.props.style].flat(3));
    expect(style.minHeight + deluxe.props.hitSlop.top + deluxe.props.hitSlop.bottom).toBeGreaterThanOrEqual(44);
  });

  it('shows none for a game with one edition, without a name, or when the search fails', async () => {
    shelves['224517'] = brassItems().slice(0, 2);
    await mount(brass);
    await flush();
    expect(chips()).toEqual([]);
    expect(deals()).toEqual(['$63.20', '$71.50']);
    await act(async () => tree.unmount());

    fetchMock.mockClear();
    await mount(<DealsSection bggId="84876" />);
    await flush();
    expect(chips()).toEqual([]);
    expect(fetchMock.mock.calls.some(([u]) => u.includes('/api/search'))).toBe(false);
    await act(async () => tree.unmount());

    gates['The Castles of Burgundy edition'] = Promise.reject(new TypeError('Network request failed'));
    gates['The Castles of Burgundy edition'].catch(() => undefined);
    await mount(castles);
    await flush();
    expect(chips()).toEqual([]);
    expect(deals()).toEqual(['$40.00']);
    expect(text()).not.toContain("Couldn't");
  });

  it('adds editions found by name later, leaving the deals as they are', async () => {
    let release!: () => void;
    gates['The Castles of Burgundy edition'] = new Promise((r) => (release = r));
    await mount(castles);
    await flush();
    expect(deals()).toEqual(['$40.00']);
    expect(chips()).toEqual([]);
    const row = tree.root.findAll((n) => String(n.props.accessibilityLabel).startsWith('Store in the US, $40.00'))[0];
    await act(async () => release());
    await flush();
    expect(chips()).toEqual(['Standard · $40*', 'Special · $150', 'Limited · $210']);
    expect(deals()).toEqual(['$40.00']);
    // The same row, not a new one.
    expect(tree.root.findAll((n) => String(n.props.accessibilityLabel).startsWith('Store in the US, $40.00'))[0]).toBe(row);
    expect(text()).not.toContain('Dice Game');
  });

  it('on the page of an edition, starts on that edition', async () => {
    await mount(<DealsSection bggId="363622" name="The Castles of Burgundy: Special Edition" />);
    await flush();
    // Two BGG games are called The Castles of Burgundy, so neither is "Standard".
    expect(chips()).toEqual(['Special · $150*', 'Limited · $210']);
    expect(deals()).toEqual(['$150.00']);
  });

  it('keeps to four chips until asked for more', async () => {
    searches['The Castles of Burgundy edition'] = search([
      ...castlesSearch().items,
      hit(60001, 'The Castles of Burgundy: Deluxe Edition'),
      hit(60002, "The Castles of Burgundy: Collector's Edition"),
      hit(60003, 'The Castles of Burgundy: Premium Edition'),
    ]);
    byItem = [
      ...castlesItems(),
      item(60001, 'The Castles of Burgundy: Deluxe Edition', { lang: ['GB'] }, null, [offer(300)]),
      item(60002, "The Castles of Burgundy: Collector's Edition", { lang: ['GB'] }, null, [offer(400)]),
      item(60003, 'The Castles of Burgundy: Premium Edition', { lang: ['GB'] }, null, [offer(500)]),
    ];
    await mount(castles);
    await flush();
    expect(chips()).toHaveLength(4);
    await press('+2 more');
    expect(chips().slice(4)).toEqual(["Collector's · $400", 'Premium · $500']);
    expect(text()).not.toContain('more');
  });

  it('follows the price setting', async () => {
    useSettingsStore.setState({ dealPriceMode: 'withoutShipping' });
    await mount(brass);
    await flush();
    expect(chips()).toEqual(['Standard · $63*', 'Deluxe · $107']);
  });

  it('has a chip for an edition only foreign stores have just when the setting includes them', async () => {
    const items = brassItems();
    items[2].prices = [offer(120, { country: 'GB' })];
    shelves['224517'] = items;
    await mount(brass);
    await flush();
    expect(deals()).toEqual(['$63.20', '$71.50']);
    expect(text()).not.toContain('Deluxe');
    expect(text()).not.toContain('abroad');
    await act(async () => useSettingsStore.setState({ dealsLocalOnly: false }));
    expect(chips()).toEqual(['Standard · $63*', 'Deluxe · $120']);
    await press('Deluxe · $120');
    expect(deals()).toEqual(['$120.00']);
  });

  it('lists stores abroad for a picked edition only by the setting, with no link to show them', async () => {
    const items = brassItems();
    items[0].prices!.push(offer(30, { country: 'GB' }));
    items[2].prices!.push(offer(120, { country: 'GB' }));
    shelves['224517'] = items;
    await mount(brass);
    await flush();
    // The main list keeps its link.
    expect(text()).toContain('Show 1 store abroad');
    await press('Deluxe · $176');
    expect(deals()).toEqual(['$176.44']);
    expect(text()).not.toContain('abroad');
    // Shown in the main list: still not for the edition.
    await press('Standard · $63');
    await press('Show 1 store abroad');
    expect(deals()).toContain('$30.00');
    await press('Deluxe · $176');
    expect(deals()).toEqual(['$176.44']);
    // The user wants stores abroad: after the one here.
    await act(async () => useSettingsStore.setState({ dealsLocalOnly: false }));
    expect(deals()).toEqual(['$176.44', '$120.00']);
    expect(text()).not.toContain('Show 1 store abroad');
  });

  it('lists every store for an edition where BoardGamePrices doesn’t cover the country', async () => {
    (deviceRegion as jest.Mock).mockImplementation(() => regionForCountry('JP'));
    const items = brassItems();
    items[2].prices = [offer(120, { country: 'GB' })];
    shelves['224517'] = items;
    await mount(brass);
    await flush();
    await press('Deluxe · $120');
    expect(deals()).toEqual(['$120.00']);
  });

  it('"See all prices" goes to the picked edition', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await mount(brass);
    await flush();
    await press('See all prices');
    expect(open).toHaveBeenLastCalledWith('https://boardgameprices.com/item/show/25329/x');
    await press('Deluxe · $176');
    await press('See all prices');
    expect(open).toHaveBeenLastCalledWith('https://boardgameprices.com/item/show/26623/x');
  });

  it('remembers each edition’s price on its own', async () => {
    await mount(brass);
    await flush();
    await press('Deluxe · $176');
    await flush();
    await press('Standard · $63');
    await flush();
    expect(text()).not.toContain('↓');
    // The picked one under a key of its own, so it can't push out the usual price.
    const { games } = JSON.parse((await AsyncStorage.getItem(PRICE_MEMORY_KEY))!);
    const lows = (id: string) => Object.values<{ low: number }>(games[id].variants).map((v) => v.low);
    expect(lows('224517')).toEqual([63.2]);
    expect(lows('224517/deluxe')).toEqual([176.44]);
  });

  it('says "sold out" instead of a price nobody can pay', async () => {
    const items = brassItems();
    items[2].prices = [offer(90, { stock: 'N' })];
    shelves['224517'] = items;
    await mount(<DealsSection bggId="224517" name="Brass: Birmingham" offerOwnPrice />);
    await flush();
    expect(chips()).toEqual(['Standard · $63*', 'Deluxe · sold out']);
    expect(chipNodes().some((n) => n.props.accessibilityLabel === 'Deluxe, sold out')).toBe(true);
    await press('Deluxe · sold out');
    expect(deals()).toEqual(['$90.00']);
    expect(text()).not.toContain('as your price');
  });

  it('looks up editions once when the name only changes its spelling', async () => {
    let release!: () => void;
    gates['The Castles of Burgundy edition'] = new Promise((r) => (release = r));
    await mount(castles);
    await flush();
    await act(async () => tree.update(<DealsSection bggId="84876" name="Castles of Burgundy" />));
    await act(async () => release());
    await flush();
    expect(chips()).toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(3); // its prices, the search, the editions' prices
  });

  it('asks for nothing more after leaving the page', async () => {
    let release!: () => void;
    gates['The Castles of Burgundy edition'] = new Promise((r) => (release = r));
    await mount(castles);
    await flush();
    await act(async () => tree.unmount());
    await act(async () => release());
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await mount(brass);
  });

  it('a Retry on one game that answers late leaves the next game alone', async () => {
    const real = fetchMock.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let tries = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (new URL(url).searchParams.get('eid') === '84876') {
        if (++tries === 1) throw new TypeError('Network request failed');
        await gate;
      }
      return real(url);
    });
    try {
      await mount(castles);
      await flush();
      await press('Retry');
      await act(async () => tree.update(brass));
      await flush();
      expect(deals()).toEqual(['$63.20', '$71.50']);
      await act(async () => release());
      await flush();
      expect(deals()).toEqual(['$63.20', '$71.50']);
    } finally {
      fetchMock.mockImplementation(real);
    }
  });

  it('reads out the edition when a row shows it', async () => {
    shelves['224517'] = [
      item(1, 'Brass: Birmingham', ['Deluxe'], '224517', [offer(90)]),
      item(2, 'Brass: Birmingham', ['Special'], '224517', [offer(95)]),
    ];
    await mount(brass);
    await flush();
    const label = (l: string) => tree.root.findAll((n) => n.props.accessibilityLabel === l).length > 0;
    expect(label('Store in the US, $90.00, Free shipping, In stock, Brass: Birmingham (Deluxe)')).toBe(true);
    await press('Special · $95');
    expect(label('Store in the US, $95.00, Free shipping, In stock')).toBe(true);
  });

  it('says so when only another edition is sold', async () => {
    shelves['224517'] = [brassItems()[2]];
    await mount(brass);
    await flush();
    expect(chips()).toEqual([]);
    expect(text()).toContain('These prices are for the Deluxe edition.');
    expect(deals()).toEqual(['$176.44']);
  });

  it('starts over on another game, and drops an answer for the last one', async () => {
    let release!: () => void;
    gates['The Castles of Burgundy edition'] = new Promise((r) => (release = r));
    await mount(castles);
    await flush();
    await act(async () => tree.update(brass));
    await flush();
    await press('Deluxe · $176');
    await act(async () => release());
    await flush();
    expect(chips()).toEqual(['Standard · $63', 'Deluxe · $176*']);
    expect(text()).not.toContain('Limited');

    await act(async () => tree.update(castles));
    await flush();
    expect(chips()[0]).toBe('Standard · $40*');
    await act(async () => tree.update(brass));
    await flush();
    expect(chips()).toEqual(['Standard · $63*', 'Deluxe · $176']);
  });
});

describe('"Use $176 as your price"', () => {
  const owned = <DealsSection bggId="224517" name="Brass: Birmingham" offerOwnPrice />;
  const field = () => tree.root.findAll((n) => n.props.accessibilityLabel === 'Your price in USD' && !!n.props.onChangeText)[0];
  const price = () => useOwnPricesStore.getState().prices['224517'];

  it('fills in the price dialog, and saves only on Save', async () => {
    await mount(owned);
    await flush();
    expect(text()).not.toContain('as your price');
    await press('Deluxe · $176');
    await press('Use $176 as your price');
    expect(field().props.value).toBe('176');
    expect(price()).toBeUndefined();
    await press('Cancel');
    expect(price()).toBeUndefined();
    await press('Use $176 as your price');
    await press('Save');
    expect(price()).toMatchObject({ amount: 176, currency: 'USD' });
    // Done: nothing left to offer.
    expect(text()).not.toContain('as your price');
  });

  it('mentions the price it would replace', async () => {
    useOwnPricesStore.getState().setPrice('224517', 60, 'USD');
    await mount(owned);
    await flush();
    await press('Deluxe · $176');
    await press('Use $176 as your price');
    expect(field().props.value).toBe('176');
    expect(text()).toContain('You saved $60 before.');
  });

  it('is not offered for an edition without a price here, or where the page offers no own price', async () => {
    const items = brassItems();
    items[2].prices = [offer(120, { stock: 'N' })];
    shelves['224517'] = items;
    await mount(owned);
    await flush();
    await press('Deluxe · sold out');
    expect(text()).not.toContain('as your price');
    await act(async () => tree.unmount());
    await AsyncStorage.clear();
    shelves['224517'] = brassItems();
    await mount(brass);
    await flush();
    await press('Deluxe · $176');
    expect(text()).not.toContain('as your price');
  });

  it('is not offered for the standard game on the page of an edition', async () => {
    searches['The Castles of Burgundy edition'] = search([hit(619, 'The Castles of Burgundy')]);
    await mount(<DealsSection bggId="363622" name="The Castles of Burgundy: Special Edition" offerOwnPrice />);
    await flush();
    await press('Standard · $40');
    expect(deals()).toEqual(['$40.00']);
    expect(text()).not.toContain('as your price');
    await press('Limited · $210');
    expect(text()).toContain('Use $210 as your price');
  });

  it('is on the game page for a game you own, not for others', async () => {
    mockParams = { id: '224517', name: 'Brass: Birmingham' };
    await mount(<GameScreen />);
    await flush();
    await press('Deluxe · $176');
    expect(text()).not.toContain('as your price');
    await act(async () => tree.unmount());
    useCollectionStore.setState({ games: [game('224517', { title: 'Brass: Birmingham' })] });
    await mount(<GameScreen />);
    await flush();
    await press('Deluxe · $176');
    await press('Use $176 as your price');
    await press('Save');
    expect(text()).toContain('Your price: $176');
  });
});
