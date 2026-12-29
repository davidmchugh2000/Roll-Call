import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import WishlistScreen from '@/app/wishlist';
import { useSettingsStore } from '@/stores/settingsStore';
import { resetCollectionWorthCache } from '@/services/collectionWorth';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/secrets', () => ({ BGG_API_TOKEN: 'test-token' }), { virtual: true });
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));
const mockPush = jest.fn();
// BGG answers come from bggBody, without the shared BGG request queue (which spaces requests ~1 s).
let mockBggBody: () => Promise<{ status: number; body: string }>;
const mockBggCalls: string[] = [];
// /thing (complexity): each call's ids are recorded, and answered by mockThings.
const mockThingCalls: string[][] = [];
let mockThings: (ids: string[]) => Promise<unknown[]>;
jest.mock('@/services/bggApi', () => {
  const actual = jest.requireActual('@/services/bggApi');
  const { parseCollection } = jest.requireActual('@/services/xmlParser');
  return {
    ...actual,
    fetchThingDetails: async (ids: string[]) => {
      mockThingCalls.push(ids);
      return mockThings(ids);
    },
    fetchWishlistItems: async (username: string) => {
      mockBggCalls.push(username);
      const { status, body } = await mockBggBody();
      if (status !== 200) throw new actual.BGGError(`HTTP ${status}`, status);
      return parseCollection(body).filter((r: { wishlist?: boolean }) => r.wishlist);
    },
  };
});
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));

type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
  unmount(): void;
};
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}

let tree: ReactTestRenderer | null = null;
const byLabel = (label: string) => tree!.root.findAll((n) => n.props.accessibilityLabel === label && !!(n.props.onPress || n.props.onValueChange));
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const mount = async (el: React.ReactElement) => {
  await act(async () => {
    tree = create(el);
  });
  await flush();
  await flush();
};

const xmlItem = (id: string, name: string, year: number, priority: number, players: [number, number], rating: number) =>
  `<item objecttype="thing" objectid="${id}" subtype="boardgame"><name sortindex="1">${name}</name><yearpublished>${year}</yearpublished>` +
  `<stats minplayers="${players[0]}" maxplayers="${players[1]}" minplaytime="30" maxplaytime="60"><rating value="N/A"><average value="${rating}"/></rating></stats>` +
  `<status own="0" wishlist="1" wishlistpriority="${priority}"/></item>`;

const WISHLIST_XML = `<items totalitems="3">${[
  xmlItem('174430', 'Gloomhaven', 2017, 1, [1, 4], 8.6),
  xmlItem('266192', 'Wingspan', 2019, 3, [1, 5], 8),
  xmlItem('822', 'Carcassonne', 2000, 3, [2, 8], 7.4),
].join('')}</items>`;

const WEIGHTS: Record<string, string> = { '174430': '3.9', '266192': '2.45', '822': '1.9' };

const offer = (ext: string, price: number) => ({
  id: Number(ext),
  name: `Item ${ext}`,
  url: `https://boardgameprices.com/item/show/${ext}`,
  versions: { lang: ['GB'] },
  external_id: ext,
  prices: [{ link: `https://boardgameprices.com/item/go?id=${ext}`, price, product: price, shipping: '0', stock: 'Y', shipping_known: true, country: 'US' }],
});

const realFetch = global.fetch;
const settingsInitial = useSettingsStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  resetCollectionWorthCache();
  mockBggCalls.length = 0;
  mockThingCalls.length = 0;
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () => ({ resolvedOptions: () => ({ locale: 'en-US' }) }) as unknown as Intl.DateTimeFormat
  );
  mockBggBody = async () => ({ status: 200, body: WISHLIST_XML });
  mockThings = async (ids) => ids.map((id) => thingItem(id, { averageweight: WEIGHTS[id] }));
  // Gloomhaven $120, Wingspan $45.50, Carcassonne not sold.
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ currency: 'USD', sitename: 'BoardGamePrices.com', url: 'https://boardgameprices.com', logo: '', items: [offer('174430', 120), offer('266192', 45.5)] }),
  })) as unknown as typeof fetch;
  useSettingsStore.setState({ ...settingsInitial, bggUsername: 'me' }, true);
  useOwnPricesStore.setState({ prices: {} });
});
afterEach(async () => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
  await act(() => tree?.unmount());
  tree = null;
});

/** Titles of the game rows on screen, in order. */
const rows = () => [
  ...new Set(
    tree!.root
      .findAll((n) => n.props.accessibilityHint === 'Opens the game page')
      .map((n) => String(n.props.accessibilityLabel).split(',')[0])
  ),
];
const press = async (label: string) => {
  const found = byLabel(label);
  if (found.length === 0) throw new Error(`Nothing labelled "${label}"`);
  await act(async () => (found[0].props.onPress ?? found[0].props.onValueChange)());
  await flush();
  await flush();
};
const type = async (text: string) => {
  const input = tree!.root.findAll((n) => n.props.accessibilityLabel === 'Search wishlist' && !!n.props.onChangeText)[0];
  await act(async () => input.props.onChangeText(text));
};
const open = () => press('Sort and filter');

describe('Wishlist search', () => {
  it('narrows the list by name and says how many of the games show', async () => {
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('3 games · updated');
    await type('wing');
    expect(rows()).toEqual(['Wingspan']);
    expect(textOf(tree!)).toContain('1 of 3 games');
    await type('');
    expect(rows()).toHaveLength(3);
    expect(textOf(tree!)).not.toContain('of 3 games');
  });

  it('says when nothing matches, and Clear search brings the games back', async () => {
    await mount(<WishlistScreen />);
    await type('zzzz');
    expect(rows()).toEqual([]);
    expect(textOf(tree!)).toContain('No games match “zzzz”.');
    expect(textOf(tree!)).not.toContain('Your BGG wishlist is empty');
    expect(textOf(tree!)).toContain('0 of 3 games');
    await press('Clear search');
    expect(rows()).toHaveLength(3);
  });
});

describe('Wishlist sorting', () => {
  it('another sort drops the priority headings and is saved', async () => {
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('Must have · 1');
    await open();
    await press('Sort by A–Z');
    await press('Close');
    expect(rows()).toEqual(['Carcassonne', 'Gloomhaven', 'Wingspan']);
    const text = textOf(tree!);
    expect(text).toContain('A–Z · 3');
    expect(text).not.toContain('Must have');
    expect(text).not.toContain('Like to have');
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).wishlistSort).toBe('name');
    await act(() => useSettingsStore.setState({ wishlistSort: 'priority' }));
    await act(() => useSettingsStore.getState().loadSettings());
    expect(useSettingsStore.getState().wishlistSort).toBe('name');
  });

  it('the rows show what they are sorted by', async () => {
    useSettingsStore.setState({ wishlistSort: 'rating' });
    await mount(<WishlistScreen />);
    expect(rows()).toEqual(['Gloomhaven', 'Wingspan', 'Carcassonne']);
    expect(textOf(tree!)).toContain('2017 · rated 8.6');
    expect(mockThingCalls).toEqual([]);
  });

  it('a saved complexity sort loads weights without opening the sheet', async () => {
    useSettingsStore.setState({ wishlistSort: 'complexity' });
    await mount(<WishlistScreen />);
    await flush();
    expect(rows()).toEqual(['Carcassonne', 'Wingspan', 'Gloomhaven']);
    expect(textOf(tree!)).toContain('2000 · Light · 1.9');
  });
});

describe('Wishlist filters', () => {
  it('price: keeps the games in the chosen ranges', async () => {
    await mount(<WishlistScreen />);
    await open();
    await press('$25–$50');
    expect(rows()).toEqual(['Wingspan']);
    await press('No price');
    expect(rows().sort()).toEqual(['Carcassonne', 'Wingspan']);
    expect(textOf(tree!)).toContain('Show 2 games');
    await press('Any price');
    expect(rows()).toHaveLength(3);
  });

  it('players: keeps games that play that many, and 8+ means 8 or more', async () => {
    await mount(<WishlistScreen />);
    await open();
    await press('1 player');
    expect(rows()).toEqual(['Gloomhaven', 'Wingspan']);
    await press('8 or more players');
    expect(rows()).toEqual(['Carcassonne']);
    expect(textOf(tree!)).toContain('Show 1 game');
    // Pressing the chosen count again turns it off.
    await press('8 or more players');
    expect(rows()).toHaveLength(3);
  });

  it('own price: offered only when there is one', async () => {
    await mount(<WishlistScreen />);
    await open();
    expect(byLabel('Only games with your price')).toHaveLength(0);
    await act(async () => useOwnPricesStore.setState({ prices: { '822': { amount: 20, currency: 'USD', at: 1 } } }));
    await press('Only games with your price');
    expect(rows()).toEqual(['Carcassonne']);
  });

  it('complexity: weights are asked for only once the sheet opens', async () => {
    await mount(<WishlistScreen />);
    expect(mockThingCalls).toEqual([]);
    await open();
    expect(mockThingCalls.map((c) => [...c].sort())).toEqual([['174430', '266192', '822']]);
    await press('Heavy complexity');
    expect(rows()).toEqual(['Gloomhaven']);
    await press('Light complexity');
    expect(rows()).toEqual(['Gloomhaven', 'Carcassonne']);
    await press('Any complexity');
    expect(rows()).toHaveLength(3);
  });

  it('complexity: says while it is still loading', async () => {
    let release: (v: unknown[]) => void = () => undefined;
    mockThings = () => new Promise((r) => (release = r));
    await mount(<WishlistScreen />);
    await open();
    // Quiet until something depends on it.
    expect(textOf(tree!)).not.toContain('Loading complexity');
    await press('Heavy complexity');
    expect(textOf(tree!)).toContain('Loading complexity from BGG…');
    expect(textOf(tree!)).toContain('Still loading…');
    expect(textOf(tree!)).toContain('No matches yet. Still loading…');
    await act(async () => release([thingItem('174430', { averageweight: '3.9' })]));
    await flush();
    expect(rows()).toEqual(['Gloomhaven']);
    expect(textOf(tree!)).not.toContain('Loading complexity');
  });

  it('complexity: says when the weights could not be loaded', async () => {
    mockThings = async () => [];
    await mount(<WishlistScreen />);
    await open();
    await press('Heavy complexity');
    await press('Close');
    expect(textOf(tree!)).toContain("Couldn't load complexity for every game. Pull down on the wishlist to try again.");
    expect(textOf(tree!)).toContain('No games match your filters.');
  });

  it('price: says when prices could not be checked, and pull to refresh checks them again', async () => {
    const working = global.fetch;
    global.fetch = jest.fn(async () => Promise.reject(new Error('down'))) as unknown as typeof fetch;
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).not.toContain("Couldn't check");
    await open();
    await press('No price');
    expect(rows()).toEqual([]);
    expect(textOf(tree!)).toContain("Couldn't check the price of every game.");
    global.fetch = working;
    // savedAt is what tells the price lookup the list was reloaded.
    await new Promise((r) => setTimeout(r, 5));
    const list = tree!.root.findAll((n) => n.props.accessibilityLabel === 'Pull to reload your wishlist' && !!n.props.onRefresh)[0];
    await act(async () => list.props.onRefresh());
    await flush();
    await flush();
    expect(rows()).toEqual(['Carcassonne']);
    expect(textOf(tree!)).not.toContain("Couldn't check");
  });

  it('price: says it is still loading instead of that nothing matches', async () => {
    let release: () => void = () => undefined;
    const working = global.fetch;
    global.fetch = jest.fn((...a: Parameters<typeof fetch>) => new Promise((r) => (release = () => r(working(...a))))) as unknown as typeof fetch;
    await mount(<WishlistScreen />);
    await open();
    await press('$25–$50');
    expect(textOf(tree!)).toContain('Checking prices…');
    expect(textOf(tree!)).not.toContain('No games match');
    await act(async () => release());
    await flush();
    await flush();
    expect(rows()).toEqual(['Wingspan']);
  });

  it('blames search and filters together when both are on', async () => {
    await mount(<WishlistScreen />);
    await open();
    await press('1 player');
    await type('zzzz');
    expect(textOf(tree!)).toContain('No games match your search and filters.');
  });

  it('a list saved by an older version shows at once, then gets its stats from BGG', async () => {
    const old = [{ bggId: '822', title: 'Carcassonne', year: 2000, thumbnail: '', priority: 3 }];
    await AsyncStorage.setItem('@rfg/cache/wishlist/me', JSON.stringify({ savedAt: Date.now(), value: old }));
    useSettingsStore.setState({ wishlistSort: 'rating' });
    let answer: () => void = () => undefined;
    mockBggBody = () => new Promise((r) => (answer = () => r({ status: 200, body: WISHLIST_XML })));
    await mount(<WishlistScreen />);
    expect(rows()).toEqual(['Carcassonne']);
    expect(textOf(tree!)).not.toContain('not rated');
    await act(async () => answer());
    await flush();
    await flush();
    expect(rows()).toEqual(['Gloomhaven', 'Wingspan', 'Carcassonne']);
  });

  it('the button says how many filters are on', async () => {
    await mount(<WishlistScreen />);
    expect(byLabel('Sort and filter').length).toBeGreaterThan(0);
    await open();
    await press('1 player');
    expect(byLabel('Sort and filter, 1 filter on').length).toBeGreaterThan(0);
    await press('$100+');
    expect(byLabel('Sort and filter, 2 filters on').length).toBeGreaterThan(0);
    await press('Close');
    // The number is drawn on the button too.
    const button = byLabel('Sort and filter, 2 filters on')[0];
    const badge = (button as unknown as { findAll: (t: (n: ReactTestInstance) => boolean) => ReactTestInstance[] })
      .findAll((n) => n.children.length === 1 && n.children[0] === '2');
    expect(badge.length).toBeGreaterThan(0);
  });

  it('Clear removes the search and filters but keeps the sort', async () => {
    await mount(<WishlistScreen />);
    expect(byLabel('Clear search and filters')).toHaveLength(0);
    await open();
    await press('Sort by A–Z');
    await press('1 player');
    await press('Close');
    await type('wing');
    await press('Clear search and filters');
    expect(rows()).toEqual(['Carcassonne', 'Gloomhaven', 'Wingspan']);
    expect(textOf(tree!)).not.toContain('of 3 games');
    expect(byLabel('Sort and filter').length).toBeGreaterThan(0);
    expect(useSettingsStore.getState().wishlistSort).toBe('name');
  });

  it('Reset puts back the sort and filters', async () => {
    await mount(<WishlistScreen />);
    await open();
    expect(byLabel('Reset sort and filters')).toHaveLength(0);
    await press('Sort by A–Z');
    await press('1 player');
    await press('Reset sort and filters');
    await press('Close');
    expect(rows()).toHaveLength(3);
    expect(textOf(tree!)).toContain('Must have · 1');
    expect(textOf(tree!)).not.toContain('of 3 games');
    expect(useSettingsStore.getState().wishlistSort).toBe('priority');
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).wishlistSort).toBe('priority');
  });

  it('says when no game passes the filters, and Clear filters brings them back', async () => {
    await mount(<WishlistScreen />);
    await open();
    await press('Under $25');
    expect(textOf(tree!)).toContain('No games match');
    await press('Close');
    expect(rows()).toEqual([]);
    expect(textOf(tree!)).toContain('No games match your filters.');
    await press('Clear filters');
    expect(rows()).toHaveLength(3);
  });
});
