import React from 'react';
import RollScreen from '@/app/(tabs)/index';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFilterStore } from '@/stores/filterStore';
import { game } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Haptics = require('expo-haptics') as { impactAsync: jest.Mock };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { AccessibilityInfo } = require('react-native');

// react-test-renderer comes with jest-expo and has no bundled types.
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

const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
function pressable(tree: ReactTestRenderer, match: (label: string) => boolean) {
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && match(text(n)));
  return hits[hits.length - 1];
}

let tree: ReactTestRenderer | null = null;
async function render() {
  await act(async () => {
    tree = create(<RollScreen />);
  });
  return tree!;
}

const collection = useCollectionStore.getState();
const friendsInitial = useFriendsStore.getState();

beforeEach(() => {
  useFilterStore.getState().resetFilters();
  useSettingsStore.setState({ bggUsername: 'me' });
  useCollectionStore.setState(collection, true);
  useFriendsStore.setState(friendsInitial, true);
  useCollectionStore.setState({
    games: [game('1', { minPlayers: 2, maxPlayers: 4 }), game('2', { minPlayers: 1, maxPlayers: 1 })],
    fetchStatus: 'success',
  });
});

afterEach(async () => {
  await act(() => tree?.unmount());
  tree = null;
});

describe('E: Roll screen review', () => {
  // Failed at review (M9, fixed): Roll 3 took voters from the raw saved
  // playingFriends, which still held a friend removed on the Friends tab, so
  // the removed friend got a turn.
  it('Roll 3 does not give a removed friend a turn', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    useCollectionStore.setState({ games: [game('1', { title: 'Azul' }), game('2', { title: 'Catan' }), game('3', { title: 'Root' })] });
    // sam was picked in Who's playing, then removed on the Friends tab.
    useFilterStore.setState({ meIsPlaying: true, playingFriends: ['sam'], playerCount: null, playerCountManual: false });
    useFriendsStore.setState({ friends: [] });
    await render();
    await act(() => pressable(tree!, (l) => l === 'Roll 3 and vote').props.onPress());
    // Adapted with the M9 fix: with the removed friend dropped, only you are
    // playing, so the sheet asks how many vote first (its normal you-only
    // flow). Pick 1 player and start; the removed friend must still get no turn.
    // The step button shows only "−"; its name is its accessibilityLabel.
    await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Fewer players' && n.props.onPress)[0].props.onPress());
    await act(() => pressable(tree!, (l) => l === 'Start voting').props.onPress());
    await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Heart Catan' && n.props.onPress)[0].props.onPress());
    const next = pressable(tree!, (l) => l === 'Next player' || l === 'See the winner');
    expect(text(next)).toBe('See the winner');
    expect(textOf(tree!)).not.toContain('sam');
  });

  it('ignores a second Roll tap while the dice are tumbling (double-tap guard)', async () => {
    jest.useFakeTimers();
    try {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      const { Animated } = jest.requireActual('react-native');
      const timing = jest.spyOn(Animated, 'timing');
      await render();
      const roll = pressable(tree!, (l) => l.startsWith('Roll 🎲'));
      const onPress = roll.props.onPress; // same closure for both taps, as before a re-render
      const before = timing.mock.calls.length;
      await act(() => {
        onPress();
      });
      const oneTap = timing.mock.calls.length - before;
      timing.mockClear();
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });
      timing.mockClear();
      const again = pressable(tree!, (l) => l.startsWith('Re-Roll')).props.onPress;
      await act(() => {
        again();
        again();
      });
      const spins = timing.mock.calls.length;
      expect(spins).toBe(oneTap);
      await act(async () => {
        jest.advanceTimersByTime(2000);
      });
      // and the button works again after it lands
      timing.mockClear();
      await act(() => pressable(tree!, (l) => l.startsWith('Re-Roll')).props.onPress());
      expect(timing.mock.calls.length).toBeGreaterThan(0);
      timing.mockRestore();
    } finally {
      jest.useRealTimers();
    }
  });

  it('mechanism modal closes on Android back (onRequestClose)', async () => {
    useCollectionStore.setState({ games: [game('1', { mechanisms: ['Deck Building'] }), game('2')] });
    await render();
    await act(() => tree!.root.findAll((n) => n.props.accessibilityHint === 'Opens the mechanism list' && n.props.onPress)[0].props.onPress());
    const modal = tree!.root.findAll((n) => n.props.presentationStyle === 'pageSheet' && 'visible' in n.props)[0];
    expect(modal.props.visible).toBe(true);
    await act(() => modal.props.onRequestClose());
    expect(tree!.root.findAll((n) => n.props.presentationStyle === 'pageSheet' && 'visible' in n.props)[0].props.visible).toBe(false);
  });

  it('8+ chip: count 8 keeps a 2-10 game, 2-6 game is dropped', async () => {
    useCollectionStore.setState({ games: [game('1', { minPlayers: 2, maxPlayers: 10 }), game('2', { minPlayers: 2, maxPlayers: 6 })] });
    await render();
    await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === '8 or more players' && n.props.onPress)[0].props.onPress());
    expect(useFilterStore.getState().playerCount).toBe(8);
    expect(textOf(tree!)).toContain('Roll 🎲 · 1 game');
  });

  // Review L24, not fixed: "8 or more players" is really "exactly 8", so a
  // 10-20 player party game is not in the pool. Relabel the chip "8" or make
  // it mean "8 or more" (it also lights for a Who's playing count of 9+): an
  // owner's call, so it stays visible as it.failing.
  it.failing('8+ chip keeps a game for 10 to 20 players', async () => {
    useCollectionStore.setState({ games: [game('1', { minPlayers: 10, maxPlayers: 20 }), game('2', { minPlayers: 2, maxPlayers: 4 })] });
    await render();
    await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === '8 or more players' && n.props.onPress)[0].props.onPress());
    expect(textOf(tree!)).toContain('Roll 🎲 · 1 game');
  });

  it('Expansions toggle changes the live count', async () => {
    useCollectionStore.setState({
      games: [game('1', { expansionIds: ['5'] }), game('2'), game('5', { isExpansion: true, parentGameId: '1' })],
    });
    await render();
    expect(textOf(tree!)).toContain('Roll 🎲 · 2 games');
    await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Include expansions' && n.props.onPress)[0].props.onPress());
    expect(textOf(tree!)).toContain('Roll 🎲 · 3 games');
  });
});
