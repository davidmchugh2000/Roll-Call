import React from 'react';
import GameScreen from '@/app/game/[id]';
import { getCachedCatalogDetails, getCatalogDetails, toCatalogDetails } from '@/services/catalogDetails';
import { getPrices } from '@/services/prices';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useFilterStore } from '@/stores/filterStore';
import { game, thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockRouter = { push: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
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
const detailsMock = getCatalogDetails as jest.MockedFunction<typeof getCatalogDetails>;
const cachedMock = getCachedCatalogDetails as jest.MockedFunction<typeof getCachedCatalogDetails>;
const pricesMock = getPrices as jest.MockedFunction<typeof getPrices>;

type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
  unmount(): void;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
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

const byLabel = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);

async function press(tree: ReactTestRenderer, label: string) {
  const hits = byLabel(tree, label);
  if (!hits.length) throw new Error(`Nothing labelled "${label}"`);
  await act(async () => hits[0].props.onPress());
}

async function pressText(tree: ReactTestRenderer, label: string) {
  const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n) === label);
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  await act(async () => hits[hits.length - 1].props.onPress());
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

const EB = 'Engine Building';
const HM = 'Hand Management';

const wingspan = game('266192', {
  title: 'Wingspan',
  mechanisms: [EB, HM, 'Card Drafting'],
  averageWeight: 2.4,
  minPlaytime: 40,
  maxPlaytime: 70,
});
const everdell = game('199792', {
  title: 'Everdell',
  mechanisms: [EB, HM, 'Worker Placement'],
  averageWeight: 2.8,
  minPlaytime: 40,
  maxPlaytime: 80,
});
const twilight = game('233078', {
  title: 'Twilight Imperium',
  mechanisms: ['Dice Rolling', 'Trading'],
  averageWeight: 4.3,
  minPlaytime: 240,
  maxPlaytime: 480,
  minPlayers: 3,
  maxPlayers: 6,
});

beforeEach(async () => {
  mockParams = { id: wingspan.bggId };
  mockRouter.push.mockReset();
  cachedMock.mockResolvedValue(null);
  // No network: the page uses the saved collection data.
  detailsMock.mockRejectedValue(new Error('offline'));
  pricesMock.mockRejectedValue(new Error('offline'));
  await act(async () => {
    useFilterStore.getState().resetFilters();
    useCollectionStore.setState({ games: [wingspan, everdell, twilight], gamePrefs: {} });
    useFriendsStore.setState({ friends: [] });
  });
});
afterEach(async () => {
  await act(async () => trees.splice(0).forEach((t) => t.unmount()));
});

describe('Roll something similar', () => {
  it('picks a close game from the roll pool, with a reason, and opens it', async () => {
    const tree = await render();
    expect(textOf(tree)).toContain('Roll something similar');
    await press(tree, 'Roll something similar');
    const text = textOf(tree);
    expect(text).toContain('Everdell');
    expect(text).toContain('Shares Engine Building and Hand Management · similar weight · similar length');
    expect(text).not.toContain('Twilight Imperium');

    const card = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityHint === 'Opens the game page');
    await act(async () => card[0].props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/game/[id]', params: { id: '199792', name: 'Everdell' } });
    // The button now rolls another.
    expect(byLabel(tree, 'Roll another similar game').length).toBeGreaterThan(0);
    expect(textOf(tree)).toContain('Roll another similar');
  });

  it('uses friends’ games when they are playing', async () => {
    await act(async () => {
      useCollectionStore.setState({ games: [wingspan] });
      useFriendsStore.setState({
        friends: [{ username: 'sam', games: [{ ...everdell, source: 'friend', friendUsername: 'sam' }], lastUpdated: null, fetchStatus: 'success' }],
      });
    });
    const tree = await render();
    await press(tree, 'Roll something similar');
    expect(textOf(tree)).toContain('No other games to roll from yet.');

    await act(async () => useFilterStore.getState().togglePlaying('sam', ['sam']));
    await press(tree, 'Roll something similar');
    expect(textOf(tree)).toContain('Everdell');
  });

  it('says so when nothing is close, and offers to clear filters that narrow the pool', async () => {
    await act(async () => useFilterStore.getState().setPlayerCount(6));
    const tree = await render();
    await press(tree, 'Roll something similar');
    expect(textOf(tree)).toContain('Nothing close enough in your games with these filters.');

    await pressText(tree, 'Clear filters');
    expect(useFilterStore.getState().playerCount).toBeNull();
    // Rolls again with the wider pool.
    expect(textOf(tree)).toContain('Everdell');
  });

  it('says when no filters are set and nothing is close', async () => {
    await act(async () => useCollectionStore.setState({ games: [wingspan, twilight] }));
    const tree = await render();
    await press(tree, 'Roll something similar');
    const text = textOf(tree);
    expect(text).toContain('Nothing close enough in your games.');
    expect(text).not.toContain('Clear filters');
  });

  it('works for a searched game from its BGG details', async () => {
    mockParams = { id: '13' };
    detailsMock.mockResolvedValue({
      value: toCatalogDetails(
        thingItem('13', {
          name: 'Catan',
          averageweight: '2.4',
          minplaytime: '45',
          maxplaytime: '75',
          links: [
            { type: 'boardgamemechanic', id: '1', value: EB },
            { type: 'boardgamemechanic', id: '2', value: HM },
          ],
        })
      ),
      savedAt: Date.now(),
      stale: false,
    });
    const tree = await render();
    await press(tree, 'Roll something similar');
    expect(textOf(tree)).toMatch(/Wingspan|Everdell/);
  });

  it('suggests an owned expansion for the similar pick, as Roll does', async () => {
    const everdellExp = { ...everdell, expansionIds: ['9001'] };
    const pearlbrook = game('9001', { title: 'Everdell: Pearlbrook', isExpansion: true, parentGameId: everdell.bggId });
    await act(async () => useCollectionStore.setState({ games: [wingspan, everdellExp, twilight, pearlbrook] }));
    const tree = await render();
    await press(tree, 'Roll something similar');
    expect(textOf(tree)).toContain('Everdell');
    expect(textOf(tree)).toContain('Add Pearlbrook?');
  });

  it('is hidden for a custom game without mechanics or weight', async () => {
    const custom = game('custom-1', { title: 'Garage Game', source: 'custom', averageWeight: 0, mechanisms: [] });
    mockParams = { id: 'custom-1' };
    await act(async () => useCollectionStore.setState({ games: [custom, everdell] }));
    const tree = await render();
    expect(textOf(tree)).toContain('Garage Game');
    expect(textOf(tree)).not.toContain('Roll something similar');
  });
});
