import React from 'react';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  SafeAreaProvider: jest.requireActual('react-native').View,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: 'medium' } }));
jest.mock('@/hooks/useWishlist', () => ({
  useWishlist: () => ({ load: { status: 'ready', savedAt: 1, items: [{ bggId: '13', title: 'Catan', priority: 3 }] }, refresh: jest.fn() }),
  useTopPrices: () => ({ prices: new Map(), own: new Set(), soldOut: new Set(), checked: new Set(), currency: 'USD', pricing: false }),
}));
jest.mock('@/hooks/useWishlistWeights', () => ({ useWishlistWeights: () => ({ weights: new Map(), status: 'done' }) }));

// The screens read Platform.OS while they load, so it is set before them.
const { Platform, KeyboardAvoidingView } = require('react-native') as typeof import('react-native');
(Platform as { OS: string }).OS = 'android';
const { game } = require('./helpers/fixtures') as typeof import('./helpers/fixtures');
const { useCollectionStore } = require('@/stores/collectionStore') as typeof import('@/stores/collectionStore');
const { useSettingsStore } = require('@/stores/settingsStore') as typeof import('@/stores/settingsStore');

type Node = { type: unknown; props: Record<string, any> };
type Tree = { root: { findAll(test: (n: Node) => boolean): Node[] }; unmount(): void };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => Tree;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: Tree;
const open = async (Screen: React.ComponentType) =>
  act(async () => {
    tree = create(<Screen />);
  });
const pressable = (label: string) =>
  tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');
const press = (label: string) => act(async () => pressable(label)[0].props.onPress());
const field = (placeholder: string) =>
  tree.root.findAll((n) => n.props.placeholder === placeholder && typeof n.props.onChangeText === 'function')[0];

beforeEach(() => {
  useSettingsStore.setState({ bggUsername: 'me' });
  useCollectionStore.setState({ fetchStatus: 'success', games: [game('1', { title: 'Azul', mechanisms: ['Deck Building'] })] });
});
afterEach(() => act(() => tree.unmount()));

describe('on Android', () => {
  it.each([
    ['Collection', () => require('@/app/(tabs)/collection').default, 'Search games…', 'Clear search', null],
    ['Wishlist', () => require('@/app/wishlist').default, 'Search wishlist…', 'Clear search', null],
    ['Mechanism', () => require('@/app/(tabs)/index').default, 'Search mechanisms…', 'Clear mechanism search', 'Mechanism: any'],
  ])('the %s search box has a clear button once something is typed', async (_name, screen, placeholder, clear, opener) => {
    await open(screen());
    if (opener) await press(opener);
    expect(pressable(clear)).toHaveLength(0);
    await act(() => field(placeholder).props.onChangeText('a'));
    expect(field(placeholder).props.value).toBe('a');
    await press(clear);
    expect(field(placeholder).props.value).toBe('');
    expect(pressable(clear)).toHaveLength(0);
  });

  it('the Mechanism sheet stays clear of the status and navigation bars', async () => {
    await open(require('@/app/(tabs)/index').default);
    await press('Mechanism: any');
    const around = tree.root
      .findAll((n) => Array.isArray(n.props.edges))
      .filter((n) => (n as unknown as Tree['root']).findAll((m) => m.props.placeholder === 'Search mechanisms…').length > 0);
    // The innermost is the sheet's own; the screen around it pads the top only.
    expect(around.at(-1)?.props.edges).toEqual(['top', 'bottom']);
  });

  it('the custom game form makes room for the keyboard', async () => {
    await open(require('@/app/(tabs)/collection').default);
    await press('Add a custom game');
    expect(tree.root.findAll((n) => n.type === KeyboardAvoidingView).map((n) => n.props.behavior)).toEqual(['padding']);
  });
});
