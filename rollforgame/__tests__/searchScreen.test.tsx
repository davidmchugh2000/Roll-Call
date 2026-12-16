import React from 'react';
import SearchScreen from '@/app/(tabs)/search';
import { searchGames } from '@/services/bggApi';
import * as search from '@/services/search';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { RECENT_SEARCHES_KEY } from '@/services/recentSearches';
import { useRecentSearchesStore } from '@/stores/recentSearchesStore';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/services/bggApi', () => ({ searchGames: jest.fn() }));
const searchOnline = searchGames as jest.MockedFunction<typeof searchGames>;

// react-test-renderer comes with jest-expo and has no bundled types.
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

function pressByText(tree: ReactTestRenderer, label: string) {
  const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).includes(label));
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  hits[hits.length - 1].props.onPress();
}

async function render(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<SearchScreen />);
  });
  // Let the saved recent searches load inside act.
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => process.nextTick(r));
  });
  return tree;
}

async function type(tree: ReactTestRenderer, value: string) {
  const input = tree.root.findAll((n) => typeof n.props.onChangeText === 'function')[0];
  await act(async () => input.props.onChangeText(value));
  await act(async () => {
    jest.advanceTimersByTime(200); // past the debounce
  });
}

describe('Search tab states', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    searchOnline.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('shows a hint before anything is typed', async () => {
    expect(textOf(await render())).toContain('Start typing a game name');
  });

  it('search box has no autocorrect or spellcheck', async () => {
    const tree = await render();
    const input = tree.root.findAll((n) => n.props.accessibilityLabel === 'Search games' && 'onChangeText' in n.props)[0];
    expect(input.props).toMatchObject({ autoCorrect: false, spellCheck: false, autoComplete: 'off' });
  });

  it('lists matches', async () => {
    const tree = await render();
    await type(tree, 'catan');
    expect(textOf(tree)).toContain('Catan');
    expect(textOf(tree)).not.toContain('No ranked games match');
  });

  it('shows the empty state for a query with no matches', async () => {
    const tree = await render();
    await type(tree, 'qxqxqxqx');
    expect(textOf(tree)).toContain('No ranked games match “qxqxqxqx”.');
  });

  it('does not flash "no matches" before the debounced results arrive', async () => {
    const tree = await render();
    const input = tree.root.findAll((n) => typeof n.props.onChangeText === 'function')[0];
    await act(async () => input.props.onChangeText('catan'));
    expect(textOf(tree)).not.toContain('No ranked games match');
    expect(textOf(tree)).not.toContain('Start typing');
  });

  it('goes back to the hint for a whitespace-only query', async () => {
    const tree = await render();
    await type(tree, 'catan');
    await type(tree, '   ');
    expect(textOf(tree)).toContain('Start typing a game name');
    expect(textOf(tree)).not.toContain('Search all of BGG');
  });

  it('shows loading, then extra games from BGG', async () => {
    let resolve: (v: { id: string; name: string; year: string }[]) => void = () => undefined;
    searchOnline.mockReturnValue(new Promise((r) => (resolve = r)));
    const tree = await render();
    await type(tree, 'zzzz');
    await act(async () => pressByText(tree, 'Search all of BGG'));
    expect(textOf(tree)).not.toContain('Search all of BGG');
    await act(async () => resolve([{ id: '123', name: 'Zzzz Unranked', year: '2021' }, { id: '', name: 'Bad', year: '' }]));
    expect(textOf(tree)).toContain('Zzzz Unranked');
    expect(textOf(tree)).not.toContain('Bad');
  });

  it('says so when BGG has nothing more', async () => {
    searchOnline.mockResolvedValue([]);
    const tree = await render();
    await type(tree, 'zzzz');
    await act(async () => pressByText(tree, 'Search all of BGG'));
    expect(textOf(tree)).toContain('No other games on BGG.');
  });

  it('announces Search all of BGG, the clear button and Retry as buttons', async () => {
    searchOnline.mockRejectedValueOnce(new Error('offline'));
    const tree = await render();
    await type(tree, 'zzzz');
    const labelled = (label: string) =>
      tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label)[0];
    expect(labelled('Search all of BGG for zzzz').props.accessibilityRole).toBe('button');
    expect(labelled('Clear search').props.accessibilityRole).toBe('button');
    await act(async () => labelled('Search all of BGG for zzzz').props.onPress());
    expect(labelled("Couldn't reach BGG. Retry").props.accessibilityRole).toBe('button');
  });

  it('shows an error with Retry when BGG is unreachable, and retries', async () => {
    searchOnline.mockRejectedValueOnce(new Error('offline'));
    const tree = await render();
    await type(tree, 'zzzz');
    await act(async () => pressByText(tree, 'Search all of BGG'));
    expect(textOf(tree)).toContain("Couldn't reach BGG");
    searchOnline.mockResolvedValueOnce([{ id: '9', name: 'Zzzz Found', year: '2020' }]);
    await act(async () => pressByText(tree, 'Retry'));
    expect(textOf(tree)).toContain('Zzzz Found');
  });

  it('ignores an older online answer that arrives after a newer one', async () => {
    const resolvers: ((v: { id: string; name: string; year: string }[]) => void)[] = [];
    searchOnline.mockImplementation(() => new Promise((r) => resolvers.push(r)));
    const tree = await render();
    await type(tree, 'zzzz');
    await act(async () => pressByText(tree, 'Search all of BGG'));
    await type(tree, 'zzzy');
    await act(async () => pressByText(tree, 'Search all of BGG'));
    await act(async () => resolvers[1]([{ id: '2', name: 'Zzzy Game', year: '2020' }]));
    await act(async () => resolvers[0]([{ id: '1', name: 'Zzzz Game', year: '2020' }]));
    expect(textOf(tree)).toContain('Zzzy Game');
    expect(textOf(tree)).not.toContain('Zzzz Game');
  });

  it('shows an error with Retry when the game list cannot be searched', async () => {
    const spy = jest.spyOn(search, 'searchCatalog').mockImplementationOnce(() => {
      throw new Error('index missing');
    });
    const tree = await render();
    await type(tree, 'catan');
    expect(textOf(tree)).toContain("Couldn't search the game list.");
    await act(async () => pressByText(tree, 'Retry'));
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(textOf(tree)).toContain('Catan');
    spy.mockRestore();
  });
});

describe('Search badges and recent searches', () => {
  const friend = (username: string, ids: string[]) => ({
    username, enabled: true, games: ids.map((id) => game(id)), lastUpdated: null, fetchStatus: 'idle' as const,
  });
  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    await AsyncStorage.clear();
    mockPush.mockReset();
    await act(async () => { useCollectionStore.setState({ games: [] }); });
    await act(async () => { useFriendsStore.setState({ friends: [] }); });
    await act(async () => { useRecentSearchesStore.setState(useRecentSearchesStore.getInitialState(), true); });
  });
  afterEach(() => jest.useRealTimers());

  const rowText = (tree: ReactTestRenderer, name: string) => {
    const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
    const rows = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).startsWith(name));
    return rows.length ? text(rows[0]) : '';
  };

  it('marks games you own', async () => {
    await act(async () => { useCollectionStore.setState({ games: [game('13', { title: 'Catan' })] }); });
    const tree = await render();
    await type(tree, 'catan');
    expect(rowText(tree, 'Catan1995')).toContain('Owned');
  });

  it("names the first friend who has it and counts the rest", async () => {
    await act(async () => { useFriendsStore.setState({ friends: [friend('sam', ['13']), friend('alex', ['13']), friend('priya', ['13', '1'])] }); });
    const tree = await render();
    await type(tree, 'catan');
    expect(rowText(tree, 'Catan1995')).toContain('sam +2 have it');
  });

  it('remembers a search once a result is opened, and offers it again', async () => {
    let tree = await render();
    await type(tree, 'catan');
    await type(tree, '');
    // Typing alone does not count.
    expect(textOf(tree)).not.toContain('Recent searches');
    await type(tree, 'catan');
    await act(async () => pressByText(tree, 'Catan1995'));
    expect(mockPush).toHaveBeenCalled();
    await type(tree, '');
    expect(textOf(tree)).toContain('Recent searches');
    expect(JSON.parse((await AsyncStorage.getItem(RECENT_SEARCHES_KEY)) ?? '[]')).toEqual(['catan']);

    // Saved for next time; tapping one searches it again.
    await act(async () => tree.unmount());
    tree = await render();
    expect(textOf(tree)).toContain('catan');
    const again = tree.root.findAll((n) => n.props.accessibilityLabel === 'Search again for catan' && n.props.onPress)[0];
    await act(async () => again.props.onPress());
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(textOf(tree)).toContain('Catan1995');
  });

  it('Delete all my data clears them, on screen and saved, and they do not come back (M20)', async () => {
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['azul', 'catan']));
    const tree = await render();
    expect(textOf(tree)).toContain('azul');

    // The Search tab stays mounted while Settings deletes everything.
    await act(async () => {
      await deleteAllMyData();
    });
    expect(textOf(tree)).not.toContain('Recent searches');
    expect(await AsyncStorage.getItem(RECENT_SEARCHES_KEY)).toBeNull();

    // The next search that opens a game is the only recent one.
    await type(tree, 'pandemic');
    await act(async () => pressByText(tree, 'Pandemic'));
    await act(async () => {
      for (let i = 0; i < 5; i++) await new Promise((r) => process.nextTick(r));
    });
    expect(JSON.parse((await AsyncStorage.getItem(RECENT_SEARCHES_KEY)) ?? '[]')).toEqual(['pandemic']);
    await type(tree, '');
    expect(textOf(tree)).not.toContain('azul');
  });

  it('Clear empties the list', async () => {
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['azul', 'catan']));
    const tree = await render();
    expect(textOf(tree)).toContain('azul');
    const clear = tree.root.findAll((n) => n.props.accessibilityLabel === 'Clear recent searches' && n.props.onPress)[0];
    await act(async () => clear.props.onPress());
    expect(textOf(tree)).not.toContain('Recent searches');
    expect(textOf(tree)).toContain('Start typing a game name');
    expect(await AsyncStorage.getItem(RECENT_SEARCHES_KEY)).toBeNull();
  });
});
