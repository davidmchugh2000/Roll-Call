import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import CollectionScreen from '@/app/(tabs)/collection';
import GameScreen from '@/app/game/[id]';
import WishlistScreen from '@/app/wishlist';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { resetCollectionWorthCache } from '@/services/collectionWorth';
import { OwnPriceSheet } from '@/components/OwnPriceSheet';
import { UnpricedSheet } from '@/components/UnpricedSheet';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { OWN_PRICES_KEY } from '@/services/ownPrices';
import { game } from './helpers/fixtures';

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
jest.mock('@/services/bggApi', () => {
  const actual = jest.requireActual('@/services/bggApi');
  const { parseCollection } = jest.requireActual('@/services/xmlParser');
  return {
    ...actual,
    fetchWishlistItems: async (username: string) => {
      mockBggCalls.push(username);
      const { status, body } = await mockBggBody();
      if (status !== 200) throw new actual.BGGError(`HTTP ${status}`, status);
      return parseCollection(body).filter((r: { wishlist?: boolean }) => r.wishlist);
    },
  };
});
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/services/catalogDetails', () => ({
  ...jest.requireActual('@/services/catalogDetails'),
  getCatalogDetails: () => new Promise(() => undefined),
  getCachedCatalogDetails: async () => null,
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

const WISHLIST_XML = `<?xml version="1.0"?><items totalitems="3">
<item objecttype="thing" objectid="174430" subtype="boardgame"><name sortindex="1">Gloomhaven</name><yearpublished>2017</yearpublished><status own="0" wishlist="1" wishlistpriority="1"/></item>
<item objecttype="thing" objectid="266192" subtype="boardgame"><name sortindex="1">Wingspan</name><yearpublished>2019</yearpublished><status own="0" wishlist="1" wishlistpriority="3"/></item>
<item objecttype="thing" objectid="822" subtype="boardgame"><name sortindex="1">Carcassonne</name><yearpublished>2000</yearpublished><status own="0" wishlist="1" wishlistpriority="3"/></item>
</items>`;

const offer = (ext: string, price: number) => ({
  id: 1000 + Number(ext.length),
  name: `Item ${ext}`,
  url: `https://boardgameprices.com/item/show/${ext}`,
  versions: { lang: ['GB'] },
  external_id: ext,
  prices: [{ link: `https://boardgameprices.com/item/go?id=${ext}`, price, product: price, shipping: '0', stock: 'Y', shipping_known: true, country: 'US' }],
});

const realFetch = global.fetch;
let fetchMock: jest.Mock;
const initial = useCollectionStore.getState();
const ownInitial = useOwnPricesStore.getState();
const settingsInitial = useSettingsStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  resetCollectionWorthCache();
  useOwnPricesStore.setState({ ...ownInitial, loaded: true }, true);
  mockParams = {};
  mockPush.mockClear();
  mockBggCalls.length = 0;
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () => ({ resolvedOptions: () => ({ locale: 'en-US' }) }) as unknown as Intl.DateTimeFormat
  );
  mockBggBody = async () => ({ status: 200, body: WISHLIST_XML });
  fetchMock = jest.fn(async (url: string) => {
    // BoardGamePrices: Gloomhaven priced, Wingspan priced, Carcassonne not sold.
    return {
      ok: true,
      status: 200,
      json: async () => ({ currency: 'USD', sitename: 'BoardGamePrices.com', url: 'https://boardgameprices.com', logo: '', items: [offer('174430', 120), offer('266192', 45.5)] }),
    };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  usePlaysStore.setState({ plays: {}, loaded: true, lastLogged: null });
  useSettingsStore.setState({ ...settingsInitial, bggUsername: 'me', showWishlist: false }, true);
  useCollectionStore.setState(initial, true);
  useCollectionStore.setState({ fetchStatus: 'success', games: [game('1', { title: 'Azul' })], toggleGame: jest.fn() });
});
afterEach(async () => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
  await act(() => tree?.unmount());
  tree = null;
});

const bggCalls = () => mockBggCalls;

const set = (id: string, amount: number, currency = 'USD') => act(async () => useOwnPricesStore.getState().setPrice(id, amount, currency));
const press = async (label: string) => {
  await act(async () => byLabel(label).slice(-1)[0].props.onPress());
  await flush();
};
const field = () => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Your price in USD' && !!n.props.onChangeText)[0];
const type = (text: string) => act(async () => field().props.onChangeText(text));
const boardGamePriceCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes('boardgameprices')).length;

const worthGames = () => {
  useSettingsStore.setState({ showCollectionWorth: true });
  useCollectionStore.setState({
    games: [
      game('174430', { title: 'Gloomhaven' }),
      game('266192', { title: 'Wingspan' }),
      game('822', { title: 'Carcassonne' }),
      game('custom-5', { title: 'Mine', source: 'custom' }),
    ],
  });
};
const worthLine = () =>
  tree!.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Collection worth') && !!n.props.onPress)[0];

describe('collection worth with your prices', () => {
  it('counts them at once, without pricing again, and says how many are yours', async () => {
    worthGames();
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('Worth about $166 via BoardGamePrices · 2 of 3 priced');
    expect(textOf(tree!)).not.toContain('you set yourself');
    const calls = boardGamePriceCalls();
    await set('174430', 100);
    await set('custom-5', 10);
    expect(textOf(tree!)).toContain('Worth about $156 via BoardGamePrices · 3 of 4 priced');
    expect(textOf(tree!)).not.toContain('Pricing your');
    expect(boardGamePriceCalls()).toBe(calls);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('custom');
    await act(async () => worthLine().props.onPress());
    expect(textOf(tree!)).toContain('2 of these are prices you set yourself, used instead of the store price.');
  });

  it('does not credit BoardGamePrices when every price is yours', async () => {
    worthGames();
    await set('174430', 0);
    await set('266192', 20);
    await set('822', 5);
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('Worth about $25 · 3 of 3 priced');
  });

  it('ignores a price in another currency', async () => {
    worthGames();
    await set('822', 5, 'EUR');
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('2 of 3 priced');
    expect(textOf(tree!)).not.toContain('you set yourself');
  });
});

describe('adding a price from the unpriced list', () => {
  it('sets it over the list, which stays open', async () => {
    worthGames();
    await mount(<CollectionScreen />);
    await act(async () => worthLine().props.onPress());
    await press('See the 1 games without a price');
    const add = byLabel('Add your price for Carcassonne')[0];
    expect(add.props.style.minHeight).toBeGreaterThanOrEqual(44);
    await press('Add your price for Carcassonne');
    expect(byLabel('Save')[0].props.disabled).toBe(true);
    await type('abc');
    expect(byLabel('Save')[0].props.disabled).toBe(true);
    await type('12,50');
    await press('Save');
    expect(useOwnPricesStore.getState().prices['822']).toMatchObject({ amount: 12.5, currency: 'USD' });
    const text = textOf(tree!);
    expect(text).toContain('Every game has a price now.');
    expect(text).not.toContain('0 without a price');
    expect(text).not.toContain('No store BoardGamePrices checks');
    expect(text).toContain('3 of 3 priced');
  });
});

describe('wishlist with your prices', () => {
  it('shows yours in place of the store’s, and takes the game off the unpriced list', async () => {
    await set('174430', 40);
    await set('822', 7.5);
    await mount(<WishlistScreen />);
    expect(byLabel('Gloomhaven, 2017, your price $40').length).toBeGreaterThan(0);
    expect(byLabel('Carcassonne, 2000, your price $7.50').length).toBeGreaterThan(0);
    expect(byLabel('Wingspan, 2019, from $46').length).toBeGreaterThan(0);
    const text = textOf(tree!);
    expect(text).toContain('$40your price');
    expect(text).toContain('via BoardGamePrices');
    expect(text).not.toContain('without a price');
  });

  it('does not credit BoardGamePrices when only yours are shown, and still links the unpriced list', async () => {
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ currency: 'USD', items: [] }) }));
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('3 without a price');
    expect(textOf(tree!)).not.toContain('via BoardGamePrices');
    await press('See the 3 games without a price');
    await press('Add your price for Wingspan');
    await type('30');
    await press('Save');
    expect(textOf(tree!)).toContain('2 without a price');
    expect(textOf(tree!)).not.toContain('via BoardGamePrices');
  });
});

describe('review fixes', () => {
  it('does not credit BoardGamePrices for a cached price of a game that is not on the wishlist', async () => {
    const at = Date.now();
    const p = { 'withShipping|local': 30, 'withShipping|all': 30, 'withoutShipping|local': 30, 'withoutShipping|all': 30 };
    await AsyncStorage.setItem(
      '@rfg/collectionWorth',
      JSON.stringify({ v: 1, region: 'USD|US|US', entries: { '13': { at, currency: 'USD', p } } })
    );
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ currency: 'USD', items: [] }) }));
    useOwnPricesStore.getState().setPrice('822', 5, 'USD');
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('2 without a price');
    expect(textOf(tree!)).not.toContain('BoardGamePrices');
  });

  it('an empty list says it is checking while prices are looked up', async () => {
    const show = (pricing: boolean) => (
      <UnpricedSheet visible games={[]} pricing={pricing} onClose={jest.fn()} onOpen={jest.fn()} />
    );
    await mount(show(true));
    expect(textOf(tree!)).toContain('Checking prices…');
    await act(() => tree!.unmount());
    await mount(show(false));
    expect(textOf(tree!)).toContain('Every game has a price now.');
  });

  it('fills the open dialog when the saved price loads, but not over typing, and explains a bad amount', async () => {
    const field = () => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Your price in USD' && !!n.props.onChangeText)[0];
    const set = (amount: number) =>
      act(async () => useOwnPricesStore.setState({ prices: { '1': { amount, currency: 'USD', at: 1 } } }));
    await mount(<OwnPriceSheet visible gameId="1" title="Azul" onClose={jest.fn()} />);
    expect(field().props.value).toBe('');
    await set(3);
    expect(field().props.value).toBe('3');
    await act(() => field().props.onChangeText('4..'));
    expect(textOf(tree!)).toContain('Type an amount like 45.50');
    await set(9);
    expect(field().props.value).toBe('4..');
  });
});

describe('your price on the game page', () => {
  const page = async (id: string, extra: Record<string, string> = {}) => {
    mockParams = { id, ...extra };
    await mount(<GameScreen />);
  };

  it('adds, edits and removes a price for an owned game', async () => {
    useCollectionStore.setState({ games: [game('13', { title: 'Catan' })] });
    await page('13');
    await press('Add your price for Catan');
    await type('45');
    await press('Save');
    expect(textOf(tree!)).toContain('Your price: $45Edit');
    expect(textOf(tree!)).not.toContain('$45.00');
    await press('Edit your price for Catan');
    expect(field().props.value).toBe('45');
    await type('45.50');
    await press('Cancel');
    expect(useOwnPricesStore.getState().prices['13'].amount).toBe(45);
    await press('Edit your price for Catan');
    expect(field().props.value).toBe('45');
    await type('0');
    await press('Save');
    expect(textOf(tree!)).toContain('Your price: $0');
    await press('Edit your price for Catan');
    await press('Remove your price');
    expect(textOf(tree!)).toContain('Add your price');
    expect(useOwnPricesStore.getState().prices).toEqual({});
  });

  it('works for a custom game', async () => {
    useCollectionStore.setState({ games: [game('custom-5', { title: 'Mine', source: 'custom' })] });
    await page('custom-5');
    await press('Add your price for Mine');
    await type('12.25');
    await press('Save');
    expect(textOf(tree!)).toContain('Your price: $12.25');
  });

  it('is offered only for owned games, the wishlist, or a game that has a price', async () => {
    await page('13');
    expect(textOf(tree!)).not.toContain('Add your price');
    await act(() => tree!.unmount());
    await page('13', { from: 'wishlist' });
    expect(textOf(tree!)).toContain('Add your price');
    await act(() => tree!.unmount());
    await set('13', 9);
    await page('13');
    expect(textOf(tree!)).toContain('Your price: $9');
  });

  it('says what was saved in another currency and leaves the field empty', async () => {
    await set('13', 40, 'EUR');
    await page('13');
    expect(textOf(tree!)).toContain('Your price: €40 · not counted in USD');
    const edit = tree!.root.findAll((n) => String(n.props.accessibilityLabel).startsWith('Edit your price for ') && !!n.props.onPress)[0];
    await act(async () => edit.props.onPress());
    expect(field().props.value).toBe('');
    expect(textOf(tree!)).toContain('You saved €40 before.');
  });

  it('shows a price that loads after the page opens', async () => {
    useOwnPricesStore.setState(ownInitial, true);
    await AsyncStorage.setItem(OWN_PRICES_KEY, JSON.stringify({ v: 1, games: { '13': { amount: 3, currency: 'USD', at: 1 } } }));
    await page('13');
    await act(async () => useOwnPricesStore.getState().loadPrices());
    expect(textOf(tree!)).toContain('Your price: $3');
  });

  it('"Delete all my data" removes it', async () => {
    await set('13', 9);
    await page('13');
    await act(async () => deleteAllMyData());
    expect(textOf(tree!)).not.toContain('Your price');
    expect(await AsyncStorage.getItem(OWN_PRICES_KEY)).toBeNull();
  });
});
