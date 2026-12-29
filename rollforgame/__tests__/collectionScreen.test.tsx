import React from 'react';
import CollectionScreen from '@/app/(tabs)/collection';
import { useCollectionStore } from '@/stores/collectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { addPlay } from '@/services/plays';
import { game } from './helpers/fixtures';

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
    await act(() => byLabel('Sort by weight')[0].props.onPress());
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
    await act(() => byLabel('Sort by not played lately')[0].props.onPress());
    const t = textOf(tree!);
    expect(t.indexOf('Azul')).toBeLessThan(t.indexOf('Catan'));
    expect(t.indexOf('Catan')).toBeLessThan(t.indexOf('Wingspan'));
    expect(t).toContain('never played');
    expect(t).toContain('played 40 days ago');
    expect(t).toContain('played 2 days ago');
    clock.mockRestore();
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
});
