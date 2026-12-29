import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SearchScreen from '@/app/(tabs)/search';
import { fetchThingDetails } from '@/services/bggApi';
import { loadManualAdds, saveCollection } from '@/services/cache';
import { useCollectionStore } from '@/stores/collectionStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: () => {} }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/services/bggApi', () => ({ searchGames: jest.fn(), fetchThingDetails: jest.fn(), fetchWishlistItems: jest.fn() }));
const things = fetchThingDetails as jest.MockedFunction<typeof fetchThingDetails>;

// react-test-renderer comes with jest-expo and has no bundled types.
type Node = { props: Record<string, any> };
type Tree = { root: { findAll(test: (n: Node) => boolean): Node[] }; unmount(): void };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => Tree;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tree: Tree;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 100; i++) await new Promise((r) => process.nextTick(r));
  });
const labelled = (label: string) =>
  tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const press = async (label: string) => {
  await act(async () => labelled(label).props.onPress());
  await settle();
};
const type = async (value: string) => {
  const input = tree.root.findAll((n) => typeof n.props.onChangeText === 'function')[0];
  await act(async () => input.props.onChangeText(value));
  await act(async () => {
    jest.advanceTimersByTime(200); // past the debounce
  });
};
const ids = () => useCollectionStore.getState().games.map((g) => g.bggId);

const ADD = 'Add Catan to my collection';
const UNDO = 'Undo adding Catan';

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick'] });
  await AsyncStorage.clear();
  things.mockReset();
  things.mockResolvedValue([]);
  useCollectionStore.setState(useCollectionStore.getInitialState(), true);
  useCollectionStore.setState({ activeUser: '', overlaysFor: '', choicesLoaded: true });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
});

async function search(query = 'catan') {
  await act(async () => {
    tree = create(<SearchScreen />);
  });
  await settle();
  await type(query);
}

it('adds from the row, keeps the search, and takes it back on a second tap', async () => {
  await search();
  await press(ADD);
  expect(ids()).toEqual(['13']);
  expect(Object.keys(await loadManualAdds(''))).toEqual(['13']);
  expect(labelled(UNDO).props.accessibilityState).toEqual({ selected: true });

  // The check mark is still there after typing something else and coming back.
  await type('');
  await type('catan');
  await press(UNDO);
  expect(ids()).toEqual([]);
  expect(await loadManualAdds('')).toEqual({});
  expect(labelled(ADD)).toBeDefined();
});

it('fills in players and times from BGG, so the added game can be rolled', async () => {
  things.mockResolvedValue([
    { id: '13', type: 'boardgame', name: 'Catan', minplayers: '3', maxplayers: '4', minplaytime: '60', maxplaytime: '120', averageweight: '2.3', links: [], playerPollData: [] } as never,
  ]);
  await search();
  await press(ADD);
  expect(useCollectionStore.getState().games[0]).toMatchObject({ minPlayers: 3, maxPlayers: 4, maxPlaytime: 120 });
});

it('offers no way to remove a game that was there before', async () => {
  useCollectionStore.setState({ games: [game('13', { title: 'Catan' })] });
  await search();
  expect(labelled(ADD)).toBeUndefined();
  expect(labelled(UNDO)).toBeUndefined();
});

it('leaves a game that BGG has listed since it was added', async () => {
  useCollectionStore.setState({ activeUser: 'ann', overlaysFor: 'ann' });
  await search();
  await press(ADD);
  await act(async () => saveCollection('ann', [game('13', { title: 'Catan' })], true));
  await press(UNDO);
  expect(ids()).toEqual(['13']);
  expect(labelled(UNDO)).toBeUndefined();
});

it('brings a hidden game back with no undo, since it was in the collection before', async () => {
  useCollectionStore.setState({
    blacklistedIds: ['13'],
    blacklistedGames: { '13': game('13', { title: 'Catan' }) },
  });
  await search();
  await press(ADD);
  expect(ids()).toEqual(['13']);
  expect(useCollectionStore.getState().blacklistedIds).toEqual([]);
  expect(labelled(UNDO)).toBeUndefined();
});
