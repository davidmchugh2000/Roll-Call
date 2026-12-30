import React from 'react';
import CollectionScreen from '@/app/(tabs)/collection';
import SettingsScreen from '@/app/(tabs)/settings';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { resetCollectionWorthCache } from '@/services/collectionWorth';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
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
const byLabel = (label: string) => tree!.root.findAll((n) => n.props.accessibilityLabel === label);
const byLabelStart = (start: string) =>
  tree!.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(start) && !!n.props.onPress);
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

const realFetch = global.fetch;
let fetchMock: jest.Mock;
const initial = useCollectionStore.getState();
const settingsInitial = useSettingsStore.getState();

const item = (ext: string, price: number) => ({
  id: 1000 + Number(ext),
  name: `Item ${ext}`,
  url: `https://boardgameprices.com/item/show/${1000 + Number(ext)}`,
  versions: { lang: ['GB'] },
  external_id: ext,
  prices: [{ link: `https://boardgameprices.com/item/go?id=${ext}`, price, product: price, shipping: '0', stock: 'Y', shipping_known: true, country: 'US' }],
});

beforeEach(async () => {
  await AsyncStorage.clear();
  resetCollectionWorthCache();
  // The test locale decides the region: these tests are US.
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () => ({ resolvedOptions: () => ({ locale: 'en-US' }) }) as unknown as Intl.DateTimeFormat
  );
  fetchMock = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      currency: 'USD',
      sitename: 'BoardGamePrices.com',
      url: 'https://boardgameprices.com',
      logo: '',
      // Game 3 has no offers: 2 of 3 priced.
      items: [item('1', 1000), item('2', 234.5)],
    }),
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
  usePlaysStore.setState({ plays: {}, loaded: true, lastLogged: null });
  useSettingsStore.setState({ ...settingsInitial, bggUsername: 'me', showCollectionWorth: false }, true);
  useCollectionStore.setState(initial, true);
  useCollectionStore.setState({
    fetchStatus: 'success',
    games: [
      game('1', { title: 'Wingspan', enabled: false }),
      game('2', { title: 'Catan' }),
      game('3', { title: 'Azul' }),
      game('4', { title: 'Friend game', source: 'friend', friendUsername: 'sam' }),
      game('custom-5', { title: 'Mine', source: 'custom' }),
    ],
    toggleGame: jest.fn(),
  });
});
afterEach(async () => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
  await act(() => tree?.unmount());
  tree = null;
});

const mount = async (el: React.ReactElement) => {
  await act(async () => {
    tree = create(el);
  });
  await flush();
};

describe('Collection tab: worth line', () => {
  it('shows nothing, and asks for nothing, while the setting is off', async () => {
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('of 5 games active');
    expect(textOf(tree!)).not.toMatch(/worth|Pricing your/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('@rfg/collectionWorth')).toBeNull();
  });

  it('shows the estimate when on, pricing only the games the user owns', async () => {
    useSettingsStore.setState({ showCollectionWorth: true });
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('Worth about $1,235 via BoardGamePrices · 2 of 3 priced');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('eid=1,2,3&');
    expect(byLabelStart('Collection worth about $1,235').length).toBeGreaterThan(0);
  });

  it('says it is pricing, with progress, while it works', async () => {
    useSettingsStore.setState({ showCollectionWorth: true });
    let release: () => void = () => undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, status: 200, json: async () => ({ currency: 'USD', items: [] }) });
        })
    );
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('Pricing your collection… 0/3');
    expect(byLabelStart('Pricing your collection').length).toBeGreaterThan(0);
    await act(async () => release());
    await flush();
    expect(textOf(tree!)).toContain('no prices yet');
  });

  it('tapping the line explains the number and links to boardgameprices.com', async () => {
    useSettingsStore.setState({ showCollectionWorth: true });
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).not.toContain('An estimate');
    await act(() => byLabelStart('Collection worth')[0].props.onPress());
    expect(textOf(tree!)).toContain('An estimate');
    expect(textOf(tree!)).toContain('BoardGamePrices.com');
    expect(textOf(tree!)).not.toContain('out of stock');
    await act(() => byLabel('Open BoardGamePrices.com')[0].props.onPress());
    expect(open).toHaveBeenCalledWith('https://boardgameprices.com');
  });

  it('says how many count at their most recent price because they are out of stock', async () => {
    useSettingsStore.setState({ showCollectionWorth: true });
    const gone = (ext: string, price: number) => ({ ...item(ext, price), prices: [{ ...item(ext, price).prices[0], stock: 'N' }] });
    const answer = (items: unknown[]) => async () => ({ ok: true, status: 200, json: async () => ({ currency: 'USD', items }) });
    const note = async () => {
      await mount(<CollectionScreen />);
      await act(() => byLabelStart('Collection worth')[0].props.onPress());
      return textOf(tree!);
    };

    fetchMock.mockImplementation(answer([gone('1', 40), item('2', 10)]));
    const one = await note();
    expect(one).toContain('Worth about $50 via BoardGamePrices · 2 of 3 priced');
    expect(one).toContain('Games never seen with a price are left out');
    expect(one).toContain('1 game is out of stock right now and counts at the most recent price found.');

    await act(() => tree!.unmount());
    await AsyncStorage.clear();
    resetCollectionWorthCache();
    fetchMock.mockImplementation(answer([gone('1', 40), gone('2', 10)]));
    expect(await note()).toContain('2 games are out of stock right now and count at the most recent price found.');
  });

  it('a second tap closes the note, on the line or on the note itself', async () => {
    useSettingsStore.setState({ showCollectionWorth: true });
    await mount(<CollectionScreen />);
    const tapLine = () => act(() => byLabelStart('Collection worth')[0].props.onPress());
    const note = () =>
      tree!.root.findAll((n) => n.props.accessibilityHint === 'Hides how this is worked out' && !n.props.accessibilityLabel && !!n.props.onPress);

    await tapLine();
    expect(textOf(tree!)).toContain('An estimate');
    await tapLine();
    expect(textOf(tree!)).not.toContain('An estimate');

    await tapLine();
    await act(() => note()[0].props.onPress());
    expect(textOf(tree!)).not.toContain('An estimate');
    expect(note()).toHaveLength(0);
  });

  it('follows the Deals price mode without asking again', async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        currency: 'USD',
        sitename: 'BoardGamePrices.com',
        url: 'https://boardgameprices.com',
        logo: '',
        items: [{ ...item('1', 50), prices: [{ ...item('1', 50).prices[0], price: 50, product: 40, shipping: '10.00' }] }],
      }),
    }));
    useSettingsStore.setState({ showCollectionWorth: true });
    await mount(<CollectionScreen />);
    expect(textOf(tree!)).toContain('Worth about $50 via BoardGamePrices · 1 of 3 priced');
    await act(async () => {
      useSettingsStore.setState({ dealPriceMode: 'withoutShipping' });
    });
    await flush();
    expect(textOf(tree!)).toContain('Worth about $40 via BoardGamePrices · 1 of 3 priced');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Settings: Show collection worth', () => {
  it('has the toggle in Deals, off by default, and turning it on saves', async () => {
    await mount(<SettingsScreen />);
    expect(textOf(tree!)).toContain("Estimated from today's cheapest new price for each game you own.");
    const toggle = byLabel('Show collection worth')[0];
    expect(toggle).toBeDefined();
    expect(useSettingsStore.getState().showCollectionWorth).toBe(false);
    await act(async () => toggle.props.onValueChange(true));
    expect(useSettingsStore.getState().showCollectionWorth).toBe(true);
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).showCollectionWorth).toBe(true);
  });
});
