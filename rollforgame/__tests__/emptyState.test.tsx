import React from 'react';
import { EmptyState } from '@/components/EmptyState';
import CollectionScreen from '@/app/(tabs)/collection';
import FriendsScreen from '@/app/(tabs)/friends';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));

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

const trees: ReactTestRenderer[] = [];
async function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(el);
  });
  trees.push(tree);
  return tree;
}
afterEach(async () => {
  for (const t of trees.splice(0)) await act(() => t.unmount());
});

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
const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label)[0];

describe('EmptyState', () => {
  it('reads its sentence as one element, and its action as a button', async () => {
    const onPress = jest.fn();
    const tree = await render(<EmptyState icon="search-outline" message="Nothing here." action={{ label: 'Retry', onPress }} />);
    const sentence = tree.root.findAll((n) => n.type === 'View' && n.props.accessibilityLabel === 'Nothing here.');
    expect(sentence).toHaveLength(1);
    const action = button(tree, 'Retry');
    expect(action.props.accessibilityRole).toBe('button');
    expect(action.props.style.minHeight).toBeGreaterThanOrEqual(44);
    await act(() => action.props.onPress());
    expect(onPress).toHaveBeenCalled();
  });

  it('has no action unless given one', async () => {
    const tree = await render(<EmptyState icon="people-outline" message="No friends yet." />);
    expect(tree.root.findAll((n) => typeof n.props.onPress === 'function')).toHaveLength(0);
    expect(textOf(tree)).toContain('No friends yet.');
  });
});

describe('empty screens (P2)', () => {
  const collection = useCollectionStore.getState();
  const friends = useFriendsStore.getState();
  beforeEach(() => {
    mockPush.mockReset();
    useCollectionStore.setState(collection, true);
    useCollectionStore.setState({ fetchStatus: 'success', games: [] });
    useFriendsStore.setState(friends, true);
  });

  it('Collection without a username points to Search and to Settings', async () => {
    useSettingsStore.setState({ bggUsername: '' });
    const tree = await render(<CollectionScreen />);
    expect(textOf(tree)).toContain('add your BGG username in Settings');
    await act(() => button(tree, 'Find games to add').props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/search');
    await act(() => button(tree, 'Go to Settings').props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/settings');
  });

  it('an empty Collection offers a sync', async () => {
    useSettingsStore.setState({ bggUsername: 'me' });
    const sync = jest.fn(() => Promise.resolve());
    useCollectionStore.setState({ syncCollection: sync });
    const tree = await render(<CollectionScreen />);
    expect(textOf(tree)).toContain('No games yet.');
    await act(() => button(tree, 'Sync your collection now').props.onPress());
    expect(sync).toHaveBeenCalledWith('me', true);
    await act(() => button(tree, 'Find games to add').props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/search');
  });

  it('a Collection search with no match and no username says so, not "No games yet"', async () => {
    useSettingsStore.setState({ bggUsername: '' });
    useCollectionStore.setState({
      games: [{ ...collection.games[0], bggId: '1', title: 'Azul', isExpansion: false, enabled: true } as never],
    });
    const tree = await render(<CollectionScreen />);
    const input = tree.root.findAll((n) => n.props.accessibilityLabel === 'Search games' && typeof n.props.onChangeText === 'function')[0];
    await act(() => input.props.onChangeText('zzzz'));
    expect(textOf(tree)).toContain('No games match “zzzz”.');
    expect(textOf(tree)).not.toContain('No games yet');
  });

  it('a Collection search with no match offers to clear it', async () => {
    useSettingsStore.setState({ bggUsername: 'me' });
    useCollectionStore.setState({
      games: [{ ...collection.games[0], bggId: '1', title: 'Azul', isExpansion: false, enabled: true } as never],
    });
    const tree = await render(<CollectionScreen />);
    const input = tree.root.findAll((n) => n.props.accessibilityLabel === 'Search games' && typeof n.props.onChangeText === 'function')[0];
    await act(() => input.props.onChangeText('zzzz'));
    expect(textOf(tree)).toContain('No games match “zzzz”.');
    await act(() => button(tree, 'Clear search').props.onPress());
    expect(textOf(tree)).toContain('Azul');
  });

  it('Friends with none says how to add one', async () => {
    const tree = await render(<FriendsScreen />);
    expect(textOf(tree)).toContain('No friends yet. Add a BGG username above');
  });
});
