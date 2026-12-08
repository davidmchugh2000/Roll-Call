// Adapted after review (stale, not a bug): FriendEntry no longer has an `enabled`
// flag (dropped in 3c2c790), so it is left out of the test friends below.
/** Review B: Roll tab (1.1 features) and a11y of icon-only controls on the list screens. */
import React from 'react';
import RollScreen from '@/app/(tabs)/index';
import CollectionScreen from '@/app/(tabs)/collection';
import FriendsScreen from '@/app/(tabs)/friends';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useFilterStore } from '@/stores/filterStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { game } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));

type ReactTestInstance = { type: unknown; props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = { root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] }; toJSON(): unknown; unmount(): void };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const textOfNode = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(textOfNode).join(''));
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

async function render(el: React.ReactElement): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(el);
  });
  return tree;
}

const own = game('1', { title: 'Own Deckbuilder', mechanisms: ['Deck Building'] });
const friendNoMatch = game('2', { title: 'Friend Worker Placement', source: 'friend', friendUsername: 'pal', mechanisms: ['Worker Placement'] });

beforeEach(() => {
  useSettingsStore.setState({ bggUsername: 'me' });
  useCollectionStore.setState({ games: [own], gamePrefs: {}, fetchStatus: 'success' } as never);
  useFriendsStore.setState({
    friends: [{ username: 'pal', games: [friendNoMatch], lastUpdated: 1, fetchStatus: 'success' }],
  } as never);
  useFilterStore.getState().resetFilters();
});

describe('B Roll: mechanism filter with friends', () => {
  // Failed on PR #3 (H6): friend games skipped the mechanism filter. Fixed in 68fdd6c.
  it('never rolls a friend game that lacks the selected mechanism', async () => {
    jest.useFakeTimers();
    useFilterStore.getState().toggleMechanism('Deck Building');
    const rolled = new Set<string>();
    const rnd = jest.spyOn(Math, 'random');
    const tree = await render(<RollScreen />);
    for (const r of [0, 0.99]) {
      rnd.mockReturnValue(r);
      const btn = tree.root.findAll((n) => typeof n.props.onPress === 'function' && /Roll/.test(textOfNode(n)) && !/Roll For/.test(textOfNode(n)));
      await act(async () => btn[btn.length - 1].props.onPress());
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      const t = textOf(tree);
      if (t.includes('Friend Worker Placement')) rolled.add('friend');
      if (t.includes('Own Deckbuilder')) rolled.add('own');
    }
    rnd.mockRestore();
    jest.useRealTimers();
    tree.unmount();
    expect(rolled.has('friend')).toBe(false);
  });

  it('lists mechanisms from friends’ games in the picker too', async () => {
    const tree = await render(<RollScreen />);
    // Open the mechanism sheet
    const any = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textOfNode(n) === 'Any');
    await act(async () => any[any.length - 1].props.onPress());
    const text = textOf(tree);
    tree.unmount();
    expect(text).toContain('Deck Building');
    // Failed at review (L28): the list came from your own games only. Fixed.
    expect(text).toContain('Worker Placement');
  });
});

/** Pressables with no text and no accessibilityLabel/role: VoiceOver can't name them. */
function unnamedPressables(tree: ReactTestRenderer): number {
  return tree.root
    .findAll((n) => typeof n.props.onPress === 'function' && typeof n.type !== 'string')
    .filter((n) => !n.props.accessibilityLabel && !/[A-Za-z0-9]/.test(textOfNode(n))).length;
}

describe('B a11y of toggles and icon buttons', () => {
  // Failed on PR #3 (M17): bare TouchableOpacity toggles. Fixed in fbf6b65.
  it('Collection: every game toggle is announced as a switch with its state', async () => {
    const tree = await render(<CollectionScreen />);
    const toggles = tree.root.findAll(
      (n) => typeof n.props.onPress === 'function' && n.props.style && n.props.style.width === 42 && n.props.style.height === 24
    );
    tree.unmount();
    expect(toggles.length).toBeGreaterThan(0);
    for (const t of toggles) {
      expect(t.props.accessibilityRole).toBe('switch');
      expect(t.props.accessibilityState).toEqual(expect.objectContaining({ checked: expect.any(Boolean) }));
    }
  });

  it('Collection: the "+" add button has a label', async () => {
    const tree = await render(<CollectionScreen />);
    const plus = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textOfNode(n) === '+');
    tree.unmount();
    expect(plus.length).toBeGreaterThan(0);
    expect(plus[0].props.accessibilityLabel).toBeTruthy();
  });

  it('Friends: icon-only buttons (✕ remove friend / remove game, toggles) have labels', async () => {
    useFriendsStore.setState({ friends: [{ username: 'pal', games: [friendNoMatch], lastUpdated: 1, fetchStatus: 'success' }] } as never);
    const tree = await render(<FriendsScreen />);
    const view = tree.root.findAll((n) => typeof n.props.onPress === 'function' && /View 1 games/.test(textOfNode(n)));
    await act(async () => view[view.length - 1].props.onPress());
    const xs = tree.root.findAll((n) => typeof n.props.onPress === 'function' && textOfNode(n) === '✕');
    const unnamed = unnamedPressables(tree);
    tree.unmount();
    expect(xs.length).toBeGreaterThan(0);
    for (const x of xs) expect(x.props.accessibilityLabel).toBeTruthy();
    expect(unnamed).toBe(0);
  });
});
