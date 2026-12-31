import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import CollectionScreen from '@/app/(tabs)/collection';
import SettingsScreen from '@/app/(tabs)/settings';
import WishlistScreen from '@/app/wishlist';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { resetCollectionWorthCache } from '@/services/collectionWorth';
import { startNewDataEpoch } from '@/services/dataEpoch';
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
const settingsInitial = useSettingsStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  resetCollectionWorthCache();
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

describe('Collection tab: wishlist button', () => {
  it('is hidden, and nothing is fetched, while the setting is off', async () => {
    await mount(<CollectionScreen />);
    expect(byLabel('Wishlist')).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows when on, and opens the wishlist', async () => {
    useSettingsStore.setState({ showWishlist: true });
    await mount(<CollectionScreen />);
    const heart = byLabel('Wishlist');
    expect(heart.length).toBeGreaterThan(0);
    await act(() => heart[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/wishlist');
    // Opening the Collection tab alone fetches nothing.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stays hidden with no BGG username', async () => {
    useSettingsStore.setState({ showWishlist: true, bggUsername: '' });
    await mount(<CollectionScreen />);
    expect(byLabel('Wishlist')).toHaveLength(0);
  });
});

describe('Settings: Show wishlist', () => {
  it('is in the BGG account card, off by default, and saves', async () => {
    await mount(<SettingsScreen />);
    expect(textOf(tree!)).toContain('Adds a gift button to the Collection tab');
    const toggle = byLabel('Show wishlist')[0];
    expect(toggle.props.value).toBe(false);
    await act(async () => toggle.props.onValueChange(true));
    expect(useSettingsStore.getState().showWishlist).toBe(true);
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).showWishlist).toBe(true);
  });

  it('loads as off from settings saved before it existed', async () => {
    await AsyncStorage.setItem('@rfg/settings', JSON.stringify({ bggUsername: 'x' }));
    useSettingsStore.setState({ showWishlist: true });
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().showWishlist).toBe(false);
  });
});

describe('Wishlist screen', () => {
  it('lists games by priority with today’s cheapest price, and credits BoardGamePrices', async () => {
    await mount(<WishlistScreen />);
    const text = textOf(tree!);
    expect(text).toContain('3 games · updated just now');
    expect(text.indexOf('Must have · 1')).toBeLessThan(text.indexOf('Gloomhaven'));
    expect(text.indexOf('Like to have · 2')).toBeLessThan(text.indexOf('Carcassonne'));
    expect(text.indexOf('Carcassonne')).toBeLessThan(text.indexOf('Wingspan'));
    expect(text).toContain('$120');
    expect(text).toContain('$46'); // whole units, as the worth line
    expect(text).toContain('Best offer found via BoardGamePrices');
    expect(bggCalls()).toHaveLength(1);
    expect(bggCalls()).toEqual(['me']);
    const priceUrl = String(fetchMock.mock.calls.find((c) => String(c[0]).includes('boardgameprices'))![0]);
    expect(priceUrl).toContain('eid=174430,266192,822&');
  });

  it('links to BoardGamePrices and opens a game page from a row', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await mount(<WishlistScreen />);
    await act(() => byLabel('Open BoardGamePrices.com')[0].props.onPress());
    expect(open).toHaveBeenCalledWith('https://boardgameprices.com');
    await act(() => byLabel('Gloomhaven, 2017, from $120')[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/game/[id]', params: { id: '174430', name: 'Gloomhaven', from: 'wishlist' } });
  });

  it('uses the saved copy on the next visit', async () => {
    await mount(<WishlistScreen />);
    await act(() => tree!.unmount());
    await mount(<WishlistScreen />);
    expect(bggCalls()).toHaveLength(1);
    expect(textOf(tree!)).toContain('Gloomhaven');
  });

  it('says so when BGG fails with nothing saved, and Try again works', async () => {
    mockBggBody = async () => ({ status: 401, body: '' });
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain("Couldn't load your wishlist from BGG.");
    mockBggBody = async () => ({ status: 200, body: WISHLIST_XML });
    await act(() => byLabel('Try loading your wishlist again')[0].props.onPress());
    await flush();
    expect(textOf(tree!)).toContain('Gloomhaven');
  });

  it('shows an empty wishlist plainly, with no price line', async () => {
    mockBggBody = async () => ({ status: 200, body: '<items totalitems="0"></items>' });
    await mount(<WishlistScreen />);
    const text = textOf(tree!);
    expect(text).toContain('Your BGG wishlist is empty.');
    expect(text).not.toContain('BoardGamePrices');
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('boardgameprices'))).toBe(false);
  });

  it('asks for a username when there is none', async () => {
    useSettingsStore.setState({ bggUsername: '' });
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('Add your BGG username in Settings');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pull to refresh asks BGG again', async () => {
    await mount(<WishlistScreen />);
    const rc = tree!.root.findAll((n) => n.props.accessibilityLabel === 'Pull to reload your wishlist' && !!n.props.onRefresh)[0];
    await act(async () => rc.props.onRefresh());
    await flush();
    expect(bggCalls()).toHaveLength(2);
  });

  it('after "Delete all my data" it loads again instead of keeping old rows', async () => {
    await mount(<WishlistScreen />);
    mockBggBody = async () => ({ status: 200, body: '<items totalitems="0"></items>' });
    await AsyncStorage.clear();
    await act(async () => startNewDataEpoch());
    await flush();
    await flush();
    expect(textOf(tree!)).toContain('Your BGG wishlist is empty.');
  });
});

describe('Sold out games', () => {
  const soldOut = (ext: string, price: number) => {
    const item = offer(ext, price);
    return { ...item, prices: item.prices.map((p) => ({ ...p, stock: 'N' })) };
  };
  const answer = (items: unknown[]) =>
    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ currency: 'USD', sitename: 'BoardGamePrices.com', url: 'https://boardgameprices.com', logo: '', items }),
    }));

  it('says "Sold out" in place of a price, sorts them last and filters them as "No price"', async () => {
    // Wingspan's $5 can't be paid.
    answer([offer('174430', 120), soldOut('266192', 5)]);
    useSettingsStore.setState({ wishlistSort: 'price' });
    await mount(<WishlistScreen />);
    const text = textOf(tree!);
    expect(text).toContain('Sold out');
    expect(text).not.toContain('$5');
    expect(text.indexOf('Gloomhaven')).toBeLessThan(text.indexOf('Carcassonne'));
    expect(text.indexOf('Carcassonne')).toBeLessThan(text.indexOf('Wingspan'));
    expect(byLabel('Wingspan, 2019, sold out').length).toBeGreaterThan(0);
    expect(text).toContain('2 without a price');

    await act(() => byLabel('Sort and filter')[0].props.onPress());
    await act(() => byLabel('No price')[0].props.onPress());
    await act(() => byLabel('Close')[0].props.onPress());
    expect(byLabel('Wingspan, 2019, sold out').length).toBeGreaterThan(0);
    expect(byLabel('Gloomhaven, 2017, from $120')).toHaveLength(0);
  });

  it('still credits BoardGamePrices when all it has to say is that they are sold out', async () => {
    answer([soldOut('174430', 120)]);
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('Stock checked via BoardGamePrices');
    expect(textOf(tree!)).not.toContain('Best offer found');
  });

  it('still says "Sold out" for a game whose last in-stock price is remembered', async () => {
    const all = (v: unknown) => ({ 'withShipping|local': v, 'withShipping|all': v, 'withoutShipping|local': v, 'withoutShipping|all': v });
    const entry = { at: Date.now(), currency: 'USD', p: all('sold_out'), last: all({ price: 45.5, at: Date.now() - 1000 }) };
    await AsyncStorage.setItem('@rfg/collectionWorth', JSON.stringify({ v: 2, region: 'USD|US|US', entries: { '266192': entry } }));
    await mount(<WishlistScreen />);
    expect(byLabel('Wingspan, 2019, sold out').length).toBeGreaterThan(0);
    expect(textOf(tree!)).not.toContain('$45');
  });

  it("collection worth counts it at the listing's price", async () => {
    answer([offer('174430', 120), soldOut('1', 30)]);
    useSettingsStore.setState({ showCollectionWorth: true });
    useCollectionStore.setState({ games: [game('1', { title: 'Azul' }), game('174430', { title: 'Gloomhaven' })] });
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('Worth about $150 via BoardGamePrices · 2 of 2 priced');
  });
});

describe('Games without a price', () => {
  it('wishlist: a link lists the unpriced games, and a row opens its page', async () => {
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('1 without a price');
    expect(textOf(tree!)).not.toContain('No store BoardGamePrices checks');
    await act(() => byLabel('See the 1 games without a price')[0].props.onPress());
    const text = textOf(tree!);
    expect(text).toContain('No store BoardGamePrices checks');
    await act(() => byLabel('Carcassonne').slice(-1)[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/game/[id]', params: { id: '822', name: 'Carcassonne', from: 'wishlist' } });
    expect(textOf(tree!)).not.toContain('No store BoardGamePrices checks');
  });

  it('wishlist: no link while prices are still loading, or when everything is priced', async () => {
    let release: () => void = () => undefined;
    const ready = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string) => new Promise((r) => (release = () => r(ready(url)))));
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).not.toContain('without a price');
    await act(async () => release());
    await flush();
    expect(textOf(tree!)).toContain('1 without a price');

    await act(() => tree!.unmount());
    mockBggBody = async () => ({ status: 200, body: WISHLIST_XML.split('\n').filter((l) => !l.includes('objectid="822"')).join('\n') });
    await AsyncStorage.removeItem('@rfg/cache/wishlist/me');
    fetchMock.mockImplementation(ready);
    await mount(<WishlistScreen />);
    expect(textOf(tree!)).toContain('2 games');
    expect(textOf(tree!)).not.toContain('without a price');
  });

  it('collection worth: the explanation links to the unpriced games', async () => {
    useSettingsStore.setState({ showCollectionWorth: true });
    useCollectionStore.setState({
      games: [game('1', { title: 'Azul' }), game('174430', { title: 'Gloomhaven' }), game('9', { title: 'Friend', source: 'friend', friendUsername: 's' })],
    });
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('1 of 2 priced');
    const line = tree!.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Collection worth about') && !!n.props.onPress)[0];
    await act(() => line.props.onPress());
    await act(() => byLabel('See the 1 games without a price')[0].props.onPress());
    expect(textOf(tree!)).toContain('1 without a price');
    await act(() => byLabel('Azul').slice(-1)[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/game/[id]', params: { id: '1', name: 'Azul' } });
  });
});
