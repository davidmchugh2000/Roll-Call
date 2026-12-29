// Adapted after review (stale, not a bug): FriendEntry no longer has an `enabled`
// flag (dropped in 3c2c790), so it is left out of the test friends below.
/** Review (E): typo-tolerant list search and "Enable N shown" (153fde1). */
import React from 'react';
import CollectionScreen from '@/app/(tabs)/collection';
import FriendsScreen from '@/app/(tabs)/friends';
import { searchGames } from '@/services/search';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { game } from '../helpers/fixtures';

jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));

type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = { root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] }; toJSON(): unknown; unmount(): void };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const items = ['Wingspan', 'King of Tokyo', 'Kingdomino', 'Ring of Fire', 'Wind', 'Mind', 'Root', 'Catan'].map((title, i) => ({ bggId: String(i + 1), title }));
const titles = (q: string) => searchGames(items, q).map((g) => g.title);

describe('E: searchGames (own lists)', () => {
  it('blank and whitespace queries show everything', () => {
    expect(titles('')).toHaveLength(items.length);
    expect(titles('   ')).toHaveLength(items.length);
  });
  it('keeps the old substring behaviour and finds a typo', () => {
    expect(titles('wingspn')).toEqual(['Wingspan']);
    expect(titles('Tokyo')).toEqual(['King of Tokyo']);
  });
  // Failed at review (M10, fixed): typo matches were added even when exact matches
  // existed, and a 4-letter word gets 1 typo, so "king" showed Wingspan, Ring of Fire.
  it('"king" shows only the King games', () => {
    expect(titles('king')).toEqual(['King of Tokyo', 'Kingdomino']);
  });
  // Failed at review (M10, fixed): "wing" also showed King of Tokyo, Kingdomino, Ring of Fire, Wind
  it('"wing" shows only Wingspan', () => {
    expect(titles('wing')).toEqual(['Wingspan']);
  });
  // Adapted with the M10 fix: this documented a false positive. Typo matches
  // now come only when nothing matches as typed, so "mind" shows only Mind.
  it('"mind" no longer shows Wind (was a documented false positive)', () => {
    expect(titles('mind')).toEqual(['Mind']);
  });
});

let tree: ReactTestRenderer | null = null;
afterEach(async () => {
  await act(() => tree?.unmount());
  tree = null;
});
const byLabel = (label: string) => tree!.root.findAll((n) => n.props.accessibilityLabel === label);

describe('E: Collection "Enable N shown"', () => {
  const initial = useCollectionStore.getState();
  beforeEach(async () => {
    useSettingsStore.setState({ bggUsername: 'me' });
    useCollectionStore.setState(initial, true);
    useCollectionStore.setState({
      fetchStatus: 'success',
      games: [
        game('1', { title: 'Wingspan' }),
        game('2', { title: 'King of Tokyo' }),
        game('3', { title: 'Kingdomino' }),
        game('4', { title: 'Azul' }),
        game('5', { title: 'Azul: Crystal Mosaic', isExpansion: true, parentGameId: '4' }),
      ],
      toggleGame: jest.fn(),
    });
    await act(async () => {
      tree = create(<CollectionScreen />);
    });
  });
  const type = (v: string) => act(() => byLabel('Search games')[0].props.onChangeText(v));
  const enabled = () => Object.fromEntries(useCollectionStore.getState().games.map((g) => [g.title, g.enabled]));

  it('touches only shown games (exact search) and their expansions', async () => {
    await type('azul');
    await act(() => byLabel('Enable 1 shown games')[0].props.onValueChange(false));
    expect(enabled()).toEqual({ Wingspan: true, 'King of Tokyo': true, Kingdomino: true, Azul: false, 'Azul: Crystal Mosaic': false });
  });

  it('a search with no match leaves everything alone', async () => {
    await type('zzzzzz');
    const t = byLabel('Enable 0 shown games')[0];
    expect(t.props.value).toBe(false);
    await act(() => t.props.onValueChange(true));
    expect(Object.values(enabled()).every(Boolean)).toBe(true);
  });

  // Failed at review (M10, fixed): "king" (to switch off the King games) also
  // matched Wingspan by one typo, so "Enable 3 shown" switched Wingspan off too.
  it('switching off "king" results leaves Wingspan on', async () => {
    await type('king');
    const toggle = tree!.root.findAll((n) => /^Enable \d+ shown games$/.test(n.props.accessibilityLabel ?? ''))[0];
    await act(() => toggle.props.onValueChange(false));
    expect(enabled().Wingspan).toBe(true);
  });
});

describe('E: Friends list toggle with a search', () => {
  const initialF = useFriendsStore.getState();
  // Failed at review (L23, fixed): Friends' "Include all of sam's games" ignored
  // the search, so with "azul" typed it switched off all 8 of sam's games.
  // Adapted with the fix: with a search the toggle is named "Include 1 shown
  // of sam's games", like Collection's "Enable N shown".
  it('only touches the shown games', async () => {
    const setAll = jest.fn();
    const games = ['Azul', 'Catan', 'Root', 'Wingspan', 'Everdell', 'Cascadia', 'Splendor', 'Hanabi'].map((title, i) =>
      game(String(i + 1), { title, source: 'friend', friendUsername: 'sam' })
    );
    useSettingsStore.setState({ bggUsername: 'me' });
    useFriendsStore.setState(initialF, true);
    useFriendsStore.setState({
      friends: [{ username: 'sam', games, lastUpdated: Date.now(), fetchStatus: 'success' }],
      setAllFriendGamesEnabled: setAll,
    });
    await act(async () => {
      tree = create(<FriendsScreen />);
    });
    const open = tree!.root.findAll((n) => n.props.accessibilityLabel === "View 8 of sam's games" && n.props.onPress)[0];
    await act(() => open.props.onPress());
    await act(() => byLabel("Search sam's games")[0].props.onChangeText('azul'));
    const toggle = byLabel("Include 1 shown of sam's games")[0];
    await act(() => toggle.props.onValueChange(false));
    // Either an ids-limited call, or no call that affects every game.
    expect(setAll).not.toHaveBeenCalledWith('sam', false);
    expect(setAll).toHaveBeenCalledWith('sam', false, ['1']);
  });
});
