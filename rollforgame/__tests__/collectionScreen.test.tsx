import React from 'react';
import { Platform } from 'react-native';
import CollectionScreen from '@/app/(tabs)/collection';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { addPlay } from '@/services/plays';
import { startNewDataEpoch } from '@/services/dataEpoch';
import { game } from './helpers/fixtures';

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

const textIn = (n: ReactTestInstance): string => n.children.map((c) => (typeof c === 'string' ? c : textIn(c))).join('');

let tree: ReactTestRenderer | null = null;
const initial = useCollectionStore.getState();
const byLabel = (label: string) => tree!.root.findAll((n) => n.props.accessibilityLabel === label);
const enabled = () => Object.fromEntries(useCollectionStore.getState().games.map((g) => [g.title, g.enabled]));

beforeEach(async () => {
  usePlaysStore.setState({ plays: {}, loaded: true, lastLogged: null });
  useSettingsStore.setState({ bggUsername: 'me' });
  useCollectionStore.setState(initial, true);
  useCollectionStore.setState({
    fetchStatus: 'success',
    games: [
      game('1', { title: 'Wingspan', enabled: false }),
      game('2', { title: 'Catan', enabled: false }),
      game('3', { title: 'Catan: Seafarers', isExpansion: true, parentGameId: '2', enabled: false }),
      game('4', { title: 'Azul', enabled: false }),
    ],
    toggleGame: jest.fn(),
  });
  await act(async () => {
    tree = create(<CollectionScreen />);
  });
});
afterEach(async () => {
  await act(() => tree?.unmount());
  tree = null;
});

const type = (v: string) => act(() => byLabel('Search games')[0].props.onChangeText(v));
const press = (label: string) => act(() => byLabel(label).find((n) => n.props.onPress)!.props.onPress());
const openSheet = () => act(() => tree!.root.findAll((n) => String(n.props.accessibilityLabel).startsWith('Sort and filter') && !!n.props.onPress)[0].props.onPress());

describe('Collection screen', () => {
  it('says "2 players" for a preferred count of 2, and "1 player" for 1', async () => {
    await act(async () => useCollectionStore.setState({ gamePrefs: { '4': { preferredPlayerCounts: [2] }, '1': { preferredPlayerCounts: [1] } } }));
    const t = textOf(tree!);
    expect(t).toContain('★ 2 players');
    expect(t).toMatch(/★ 1 player(?!s)/);
  });

  it('finds a game despite a typo (I10)', async () => {
    await type('wingspn');
    expect(textOf(tree!)).toContain('Wingspan');
    expect(textOf(tree!)).not.toContain('Azul');
  });

  it('leaves the clear button to iPhone, which draws its own; Android gets one', async () => {
    await type('a');
    expect(byLabel('Clear search').length > 0).toBe(Platform.OS === 'android');
    const input = tree!.root.findAll((n) => n.props.accessibilityLabel === 'Search games' && 'onChangeText' in n.props)[0];
    expect(input.props.clearButtonMode).toBe('while-editing');
  });

  it('search box: no autocorrect or spellcheck, and a tap on a game counts while the keyboard is up', async () => {
    await type('a');
    const input = tree!.root.findAll((n) => n.props.accessibilityLabel === 'Search games' && 'onChangeText' in n.props)[0];
    expect(input.props).toMatchObject({ autoCorrect: false, spellCheck: false, autoComplete: 'off', autoCapitalize: 'none' });
    const list = tree!.root.findAll((n) => n.props.keyboardShouldPersistTaps === 'handled');
    expect(list.length).toBeGreaterThan(0);
  });

  it('enables all games when there is no search (Q9)', async () => {
    expect(textOf(tree!)).toContain('Enable all');
    await act(() => byLabel('Enable all games')[0].props.onValueChange(true));
    expect(Object.values(enabled()).every(Boolean)).toBe(true);
  });

  it('labels the toggle "Enable N shown" and enables only the shown games (Q9)', async () => {
    await type('catan');
    expect(textOf(tree!)).toContain('Enable 1 shown');
    expect(textOf(tree!)).not.toContain('Enable all');
    await act(() => byLabel('Enable 1 shown games')[0].props.onValueChange(true));
    expect(enabled()).toEqual({ Wingspan: false, Catan: true, 'Catan: Seafarers': true, Azul: false });
    // Now everything shown is on, so the toggle turns the shown games off again.
    await act(() => byLabel('Enable 1 shown games')[0].props.onValueChange(false));
    expect(Object.values(enabled()).every((v) => !v)).toBe(true);
  });

  it('sorts by complexity by the real weight, your own rating first and unknown last', async () => {
    await act(async () => {
      useCollectionStore.setState({
        games: [
          game('1', { title: 'Azul', averageWeight: 1.77, complexityLabel: 'Light' }),
          game('2', { title: 'Codenames', averageWeight: 1.26, complexityLabel: 'Light' }),
          game('3', { title: 'Homemade', averageWeight: 0, complexityLabel: 'Light' }),
          game('4', { title: 'Brass', averageWeight: 3.9, complexityLabel: 'Heavy' }),
          game('5', { title: 'Wingspan', averageWeight: 2.4, complexityLabel: 'Medium Light' }),
        ],
        gamePrefs: { '4': { manualWeight: 1.5 } },
      });
    });
    await openSheet();
    await press('Sort by weight');
    await press('Close');
    const t = textOf(tree!);
    const order = ['Codenames', 'Brass', 'Azul', 'Wingspan', 'Homemade'];
    expect([...order].sort((a, b) => t.indexOf(a) - t.indexOf(b))).toEqual(order);
  });

  it('sorts by "Not played lately": never played first, then longest ago (B3)', async () => {
    // Day counts are calendar days; a fixed midday clock keeps them stable at any real time of day.
    const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    await act(async () => {
      usePlaysStore.setState({ plays: addPlay(addPlay({}, '1', now - 2 * 86400000), '2', now - 40 * 86400000) });
    });
    await openSheet();
    await press('Sort by not played lately');
    await press('Close');
    const t = textOf(tree!);
    expect(t.indexOf('Azul')).toBeLessThan(t.indexOf('Catan'));
    expect(t.indexOf('Catan')).toBeLessThan(t.indexOf('Wingspan'));
    expect(t).toContain('never played');
    expect(t).toContain('played 40 days ago');
    expect(t).toContain('played 2 days ago');
    clock.mockRestore();
  });

  const show = (games: ReturnType<typeof game>[]) => act(async () => useCollectionStore.setState({ games }));
  const inOrder = (names: string[]) => {
    const t = textOf(tree!);
    names.forEach((n) => expect(t).toContain(n));
    expect([...names].sort((a, b) => t.indexOf(a) - t.indexOf(b))).toEqual(names);
  };

  it('finds an owned expansion and shows it opened under its base game', async () => {
    await show([
      game('1', { title: 'Wingspan' }),
      game('2', { title: 'Wingspan: European Expansion', isExpansion: true, parentGameId: '1' }),
      game('3', { title: 'Wingspan: Oceania Expansion', isExpansion: true, parentGameId: '1' }),
      game('4', { title: 'Azul' }),
    ]);
    await type('wingspan europ');
    expect(textOf(tree!)).toContain('Enable 1 shown');
    expect(textOf(tree!)).toContain('European Expansion');
    expect(textOf(tree!)).not.toContain('Oceania');
    // "Enable N shown" acts on what was found, not on the base game shown around it.
    await act(() => byLabel('Enable 1 shown games')[0].props.onValueChange(false));
    expect(enabled()).toMatchObject({ Wingspan: true, 'Wingspan: European Expansion': false, 'Wingspan: Oceania Expansion': true });
    expect(textOf(tree!)).not.toContain('Azul');
    // It can be closed, and a search for the base game keeps its expansions folded.
    await act(() => byLabel('1 expansion')[0].props.onPress());
    expect(textOf(tree!)).not.toContain('European Expansion');
    await type('azul');
    await type('wingspan');
    expect(textOf(tree!)).toContain('2 expansions');
    expect(textOf(tree!)).not.toContain('European Expansion');
  });

  it('lists an expansion under a base game you own when BGG names another one first', async () => {
    // As already saved: only the first parent (not owned) is known, but Catan lists the expansion.
    await show([
      game('1', { title: 'Catan', expansionIds: ['2'] }),
      game('2', { title: 'Multi Base Promo', isExpansion: true, parentGameId: '99' }),
    ]);
    expect(textOf(tree!)).toContain('1 expansion');
    expect(textOf(tree!)).not.toContain('Other expansions');
  });

  it('lists expansions without an owned base game at the end, and only then shows that group', async () => {
    expect(textOf(tree!)).not.toContain('Other expansions');
    await show([
      game('1', { title: 'Orphan Box', isExpansion: true, enabled: false }),
      game('2', { title: 'Lost Promo', isExpansion: true, parentGameId: '99', enabled: false }),
      game('3', { title: 'Wingspan', enabled: false }),
    ]);
    inOrder(['Wingspan', 'Other expansions', 'Lost Promo', 'Orphan Box']);
    await type('orphan');
    expect(textOf(tree!)).toContain('Orphan Box');
    expect(textOf(tree!)).not.toContain('No games match');
    await act(() => byLabel('Enable 1 shown games')[0].props.onValueChange(true));
    expect(enabled()).toEqual({ 'Orphan Box': true, 'Lost Promo': false, Wingspan: false });
  });

  it('sorts titles without a leading The, A or An', async () => {
    await show(['The Crew', 'Tapestry', 'A Feast for Odin', 'An Age Contrived', 'Azul', 'Dominion'].map((title, i) => game(String(i), { title })));
    inOrder(['An Age Contrived', 'Azul', 'The Crew', 'Dominion', 'A Feast for Odin', 'Tapestry']);
  });

  it('sorts by your own rating, highest first and unrated last; the sort is hidden without ratings', async () => {
    await openSheet();
    expect(byLabel('Sort by name')).not.toHaveLength(0);
    expect(byLabel('Sort by your rating')).toHaveLength(0);
    await press('Close');
    await show([
      game('1', { title: 'Azul' }),
      game('2', { title: 'Brass', userRating: 7.5 }),
      game('3', { title: 'Catan', userRating: 9 }),
    ]);
    await openSheet();
    await press('Sort by your rating');
    await press('Close');
    inOrder(['Catan', 'Brass', 'Azul']);
    expect(textOf(tree!)).toContain('you: 9');
    expect(textOf(tree!)).toContain('you: 7.5');
  });

  it('syncs on pull to refresh, with no Refresh link in the header (P1)', async () => {
    expect(textOf(tree!)).not.toContain('Refresh');
    const sync = jest.fn(() => Promise.resolve());
    await act(() => useCollectionStore.setState({ syncCollection: sync }));
    const control = tree!.root.findAll((n) => n.props.accessibilityLabel === 'Pull to sync your collection')[0];
    expect(control.props.refreshing).toBe(false);
    await act(() => control.props.onRefresh());
    expect(sync).toHaveBeenCalledWith('me', true);
  });

  const box = [
    game('1', { title: 'Azul', minPlayers: 2, maxPlayers: 4 }),
    game('2', { title: 'Catan', minPlayers: 3, maxPlayers: 4, expansionIds: ['3'], mechanisms: ['Trading'] }),
    game('3', { title: 'Catan: 5-6 Players', isExpansion: true, parentGameId: '2', minPlayers: 5, maxPlayers: 6 }),
    game('4', { title: 'Codenames', minPlayers: 4, maxPlayers: 8, enabled: false }),
    game('5', { title: 'Lost Promo', isExpansion: true, parentGameId: '99', minPlayers: 1, maxPlayers: 2 }),
  ];

  it('has no sort chips on the tab, only the filter button', async () => {
    expect(byLabel('Sort by name')).toHaveLength(0);
    expect(byLabel('Sort and filter')).not.toHaveLength(0);
  });

  it('filters as Roll does: your own player counts and owned expansions count, and they stay with their base game', async () => {
    await show(box);
    await openSheet();
    await press('6 players');
    expect(textOf(tree!)).toContain('Show 2 games');
    await press('Close');
    expect(textOf(tree!)).toContain('2 of 3 games');
    expect(textOf(tree!)).toContain('Catan');
    expect(textOf(tree!)).toContain('1 expansion');
    expect(textOf(tree!)).not.toContain('Azul');
    expect(textOf(tree!)).not.toContain('Lost Promo');
    expect(byLabel('Sort and filter, 1 filter on')).not.toHaveLength(0);
    await act(async () => useCollectionStore.setState({ gamePrefs: { '4': { preferredPlayerCounts: [5] } } }));
    expect(textOf(tree!)).toContain('1 of 3 games');
    await press('Clear search and filters');
    expect(textOf(tree!)).toContain('games active');
    expect(textOf(tree!)).toContain('Azul');
  });

  it('combines filters with search, and "Enable N shown" switches only what is shown', async () => {
    await show(box.map((g) => ({ ...g, enabled: false })));
    await openSheet();
    await press('Mechanism: any');
    await act(() => byLabel('Trading').find((n) => n.props.onPress)!.props.onPress());
    expect(textOf(tree!)).toContain('Show 1 game');
    expect(textOf(tree!)).toContain('Enable 1 shown');
    await act(() => byLabel('Enable 1 shown games')[0].props.onValueChange(true));
    expect(enabled()).toEqual({ Azul: false, Catan: true, 'Catan: 5-6 Players': true, Codenames: false, 'Lost Promo': false });
    await type('azul');
    expect(textOf(tree!)).toContain('No games match your search and filters.');
    await press('Clear all');
    expect(textOf(tree!)).toContain('Azul');
    expect(textOf(tree!)).toContain('Enable all');
  });

  it.each([
    ['another username', () => useSettingsStore.setState({ bggUsername: 'someone-else' })],
    ['"Delete all my data"', () => startNewDataEpoch()],
  ])('starts without search and filters after %s', async (_, change) => {
    await openSheet();
    await press('Heavy complexity');
    await press('Close');
    await type('azul');
    expect(textOf(tree!)).toContain('No games match your search and filters.');
    await act(async () => change());
    expect(textOf(tree!)).toContain('games active');
    expect(textOf(tree!)).toContain('Wingspan');
  });

  it('offers to clear the filters when nothing matches', async () => {
    await openSheet();
    await press('Heavy complexity');
    await press('Close');
    expect(textOf(tree!)).toContain('0 of 3 games');
    expect(textOf(tree!)).toContain('No games match your filters.');
    await act(() => tree!.root.findAll((n) => !!n.props.onPress && textIn(n) === 'Clear filters')[0].props.onPress());
    expect(textOf(tree!)).toContain('Wingspan');
  });

  it('stays quick with 1,000 games', async () => {
    await show(Array.from({ length: 1000 }, (_, i) => game(String(i), { title: `Game ${i}`, minPlayers: 1, maxPlayers: 1 + (i % 6) })));
    await openSheet();
    const start = performance.now();
    await press('4 players');
    expect(performance.now() - start).toBeLessThan(1500);
    expect(textOf(tree!)).toContain('of 1000 games');
  });
});
