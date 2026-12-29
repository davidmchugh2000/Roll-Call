import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import GameScreen from '@/app/game/[id]';
import { getCachedCatalogDetails, getCatalogDetails, toCatalogDetails } from '@/services/catalogDetails';
import { getPrices, parsePriceResponse } from '@/services/prices';
import { rawPrices } from './helpers/pricesFixture';
import { collectionEntryFor, friendsOwning, ownersLine } from '@/services/ownership';
import { loadManualAdds } from '@/services/cache';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { game, thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: '13' }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/services/catalogDetails', () => {
  const actual = jest.requireActual('@/services/catalogDetails');
  return { ...actual, getCatalogDetails: jest.fn(), getCachedCatalogDetails: jest.fn() };
});
jest.mock('@/services/prices', () => {
  const actual = jest.requireActual('@/services/prices');
  return { ...actual, getPrices: jest.fn() };
});

type ReactTestInstance = { type: unknown; props: Record<string, any>; children: (ReactTestInstance | string)[] };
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

const trees: ReactTestRenderer[] = [];
async function render(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<GameScreen />);
  });
  trees.push(tree);
  return tree;
}

const catan = toCatalogDetails(
  thingItem('13', { name: 'Catan', minplayers: '3', maxplayers: '4', averageweight: '2.3', links: [{ type: 'boardgamemechanic', id: '1', value: 'Trading', inbound: false }] } as never)
);
const friend = (username: string, ids: string[]) => ({
  username, lastUpdated: null, fetchStatus: 'idle' as const,
  games: ids.map((id) => game(id, { title: id === '13' ? 'Catan' : `Game ${id}`, source: 'friend', friendUsername: username })),
});
const initialCollection = useCollectionStore.getState();

beforeEach(async () => {
  await AsyncStorage.clear();
  (getCachedCatalogDetails as jest.Mock).mockResolvedValue(null);
  (getCatalogDetails as jest.Mock).mockResolvedValue({ value: catan, savedAt: Date.now(), stale: false });
  (getPrices as jest.Mock).mockResolvedValue({ value: parsePriceResponse(rawPrices, '13'), savedAt: Date.now(), stale: false });
  await act(async () => {
    useCollectionStore.setState(initialCollection, true);
    useFriendsStore.setState({ friends: [] });
  });
});
afterEach(async () => {
  await act(async () => trees.splice(0).forEach((t) => t.unmount()));
});

describe('ownership helpers', () => {
  it('lists friends who own the game', () => {
    expect(friendsOwning([friend('Sam', ['13']), friend('Alex', ['2', '13']), friend('Kim', ['5'])], '13')).toEqual(['Sam', 'Alex']);
  });

  it('words the line, and gives nothing when no friend has it', () => {
    expect(ownersLine([], true)).toBeNull();
    expect(ownersLine(['Sam', 'Alex'], true)).toBe('Also owned by Sam, Alex');
    expect(ownersLine(['Sam'], false)).toBe('Owned by Sam');
    expect(ownersLine(['A', 'B', 'C', 'D', 'E'], true)).toBe('Also owned by A, B, C and 2 more');
  });

  it('builds an own entry from BGG details, or from a friend copy when there is one', () => {
    const fromDetails = collectionEntryFor('13', { details: catan });
    expect(fromDetails).toMatchObject({ bggId: '13', title: 'Catan', minPlayers: 3, maxPlayers: 4, source: 'own', enabled: true, mechanisms: ['Trading'] });
    const copy = game('13', { title: 'Catan', source: 'friend', friendUsername: 'Sam', userRating: 9, enabled: false, playerPollData: [{ numPlayers: '4', best: 9, recommended: 1, notRecommended: 0 }] });
    const fromFriend = collectionEntryFor('13', { details: catan, friendGame: copy });
    expect(fromFriend.source).toBe('own');
    expect(fromFriend.enabled).toBe(true);
    expect(fromFriend.friendUsername).toBeUndefined();
    expect(fromFriend).not.toHaveProperty('userRating');
    expect(fromFriend.playerPollData).toHaveLength(1);
    expect(collectionEntryFor('77', { name: 'Mystery' }).title).toBe('Mystery');
  });
});

describe('game page: collection status and owners', () => {
  it('offers "Add to my collection" for a game you do not own, and saves it as a manual add', async () => {
    const tree = await render();
    expect(textOf(tree)).toContain('Add to my collection');
    expect(textOf(tree)).not.toContain('In collection ✓');
    const button = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Add to my collection')[0];
    expect(button.props.accessibilityRole).toBe('button');
    await act(async () => button.props.onClick());
    expect(textOf(tree)).toContain('In collection ✓');
    expect(textOf(tree)).toContain('Your preferences');
    expect(textOf(tree)).not.toContain('Add to my collection');
    expect(useCollectionStore.getState().games.map((g) => g.bggId)).toEqual(['13']);
    expect(Object.keys(await loadManualAdds())).toEqual(['13']);
  });

  it('brings back a hidden game when added again', async () => {
    await act(async () => useCollectionStore.setState({ blacklistedIds: ['13'] }));
    const tree = await render();
    const button = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Add to my collection')[0];
    await act(async () => button.props.onClick());
    expect(useCollectionStore.getState().blacklistedIds).toEqual([]);
    expect(useCollectionStore.getState().games.map((g) => g.bggId)).toEqual(['13']);
  });

  it('shows "In collection ✓" and the friends who also own it', async () => {
    await act(async () => {
      useCollectionStore.setState({ games: [game('13', { title: 'Catan' })] });
      useFriendsStore.setState({ friends: [friend('Sam', ['13']), friend('Alex', ['13']), friend('Kim', ['5'])] });
    });
    const text = textOf(await render());
    expect(text).toContain('In collection ✓');
    expect(text).not.toContain('Add to my collection');
    expect(text).toContain('Also owned by Sam, Alex');
    expect(text).not.toContain('Kim');
  });

  it('hides the owners line when no friend has the game', async () => {
    await act(async () => useFriendsStore.setState({ friends: [friend('Kim', ['5'])] }));
    const text = textOf(await render());
    expect(text).not.toContain('owned by');
    expect(text).not.toContain('Owned by');
  });

  it("keeps BGG's player votes with the added game", async () => {
    const votes = [{ numPlayers: '4', best: 30, recommended: 5, notRecommended: 1 }];
    (getCatalogDetails as jest.Mock).mockResolvedValue({ value: { ...catan, playerPollData: votes }, savedAt: Date.now(), stale: false });
    const tree = await render();
    const button = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Add to my collection')[0];
    await act(async () => button.props.onClick());
    expect(useCollectionStore.getState().games[0].playerPollData).toEqual(votes);
    expect((await loadManualAdds())['13'].playerPollData).toEqual(votes);
  });

  it('a game added before BGG answered gets its facts and votes when they arrive, and stays switched off', async () => {
    const votes = [{ numPlayers: '4', best: 30, recommended: 5, notRecommended: 1 }];
    await act(async () => {
      await useCollectionStore.getState().addGame(collectionEntryFor('13', { name: 'Catan' }));
      await useCollectionStore.getState().toggleGame('13');
    });
    (getCatalogDetails as jest.Mock).mockResolvedValue({ value: { ...catan, playerPollData: votes }, savedAt: Date.now(), stale: false });
    await render();
    const filled = { minPlayers: 3, maxPlayers: 4, playerPollData: votes };
    expect(useCollectionStore.getState().games).toEqual([expect.objectContaining({ ...filled, enabled: false })]);
    expect((await loadManualAdds())['13']).toMatchObject(filled);
  });
});
