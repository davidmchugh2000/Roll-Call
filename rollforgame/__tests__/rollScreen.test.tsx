import React from 'react';
import RollScreen from '@/app/(tabs)/index';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFilterStore } from '@/stores/filterStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));
const Haptics = require('expo-haptics') as { impactAsync: jest.Mock };
const { AccessibilityInfo } = require('react-native');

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
  usePlaysStore.setState({ plays: {}, loaded: true, lastLogged: null });
  useFilterStore.getState().resetFilters();
  useSettingsStore.setState({ bggUsername: 'me', rollStyle: 'random' });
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

describe('Roll screen', () => {
  it('shows the live pool size on the Roll button', async () => {
    await render();
    expect(textOf(tree!)).toContain('Roll · 2 games');
    await act(() => useFilterStore.getState().setPlayerCount(3));
    expect(textOf(tree!)).toContain('Roll · 1 game');
  });

  it('counts a game you and a friend own once', async () => {
    useFriendsStore.setState({
      friends: [{
        username: 'bob', lastUpdated: null, fetchStatus: 'idle',
        games: [game('1', { source: 'friend', friendUsername: 'bob' }), game('9', { source: 'friend', friendUsername: 'bob' })],
      }],
    });
    await render();
    expect(textOf(tree!)).toContain('Roll · 2 games');
    // Picking bob in Who's playing adds his games; Players stays at Any.
    await act(() => pressable(tree!, (l) => l === 'bob').props.onPress());
    expect(useFilterStore.getState().playerCount).toBeNull();
    expect(textOf(tree!)).toContain('Roll · 3 games'); // 1 (both own it), 2 and 9
    expect(textOf(tree!)).toContain("Who's playing");
  });

  it('turns the button into "Clear filters" when nothing matches, keeping who is playing', async () => {
    useFriendsStore.setState({ friends: [{ username: 'bob', lastUpdated: null, fetchStatus: 'idle', games: [] }] });
    await render();
    await act(() => pressable(tree!, (l) => l === 'bob').props.onPress());
    await act(() => useFilterStore.getState().setPlayerCount(6));
    const button = pressable(tree!, (l) => l === 'No matches. Clear filters');
    expect(button.props.disabled).toBe(false);
    await act(() => button.props.onPress());
    expect(useFilterStore.getState()).toMatchObject({ playerCount: null, meIsPlaying: true, playingFriends: ['bob'] });
    expect(textOf(tree!)).toContain('Roll · 2 games');
  });

  it('offers nothing to clear when there are no games and no filters', async () => {
    useCollectionStore.setState({ games: [game('1', { enabled: false })] });
    await render();
    expect(pressable(tree!, (l) => l === 'No games to roll yet').props.disabled).toBe(true);
  });

  it('shows a dismissible banner over saved games when a sync fails', async () => {
    useCollectionStore.setState({ fetchStatus: 'error', errorMessage: 'BGG down' });
    await render();
    expect(textOf(tree!)).toContain("Couldn't sync with BGG");
    expect(textOf(tree!)).toContain('Roll · 2 games');
    await act(() => pressable(tree!, (l) => l === '✕').props.onPress());
    expect(textOf(tree!)).not.toContain("Couldn't sync with BGG");
  });

  it('keeps the full error screen when nothing is saved', async () => {
    useCollectionStore.setState({ games: [], fetchStatus: 'error', errorMessage: 'BGG down' });
    await render();
    expect(textOf(tree!)).toContain("Couldn't load collection");
  });

  it('shows Reset only when a filter is set, and it clears them', async () => {
    await render();
    const hasReset = () => tree!.root.findAll((n) => typeof n.props.onPress === 'function' && text(n) === 'Reset').length > 0;
    expect(hasReset()).toBe(false);
    await act(() => useFilterStore.getState().setPlayerCount(6));
    expect(hasReset()).toBe(true);
    await act(() => pressable(tree!, (l) => l === 'Reset').props.onPress());
    expect(useFilterStore.getState().playerCount).toBeNull();
    expect(hasReset()).toBe(false);
  });

  it('shows the Expansions toggle even when no game has mechanisms (Q8)', async () => {
    await render();
    expect(textOf(tree!)).toContain('Expansions');
    expect(textOf(tree!)).not.toContain('Mechanism');
    await act(() => useCollectionStore.setState({ games: [game('1', { mechanisms: ['Deck Building'] })] }));
    expect(textOf(tree!)).toContain('Mechanism');
  });

  it('"Clear" on the mechanism sheet clears and leaves the sheet open', async () => {
    useCollectionStore.setState({ games: [game('1', { mechanisms: ['Deck Building'] })] });
    useFilterStore.getState().toggleMechanism('Deck Building');
    await render();
    const sheet = () => tree!.root.findAll((n) => n.props.visible !== undefined && n.props.onRequestClose !== undefined);
    await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Mechanism: 1 selected' && !!n.props.onPress)[0].props.onPress());
    const open = () => sheet().filter((n) => n.props.visible).length;
    expect(open()).toBeGreaterThan(0);
    await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Clear mechanisms' && !!n.props.onPress)[0].props.onPress());
    expect(useFilterStore.getState().mechanismFilter).toEqual([]);
    expect(open()).toBeGreaterThan(0);
  });

  it('has Players chips 1 to 8+ and 8+ lights up for 9 (I5)', async () => {
    await render();
    const chips = tree!.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel?.includes('player'));
    expect([...new Set(chips.map((n) => n.props.accessibilityLabel))]).toEqual([
      'Any number of players', '1 player', '2 players', '3 players', '4 players',
      '5 players', '6 players', '7 players', '8 or more players',
    ]);
    await act(() => useFilterStore.getState().setPlayerCount(9));
    const eight = tree!.root.findAll((n) => n.props.accessibilityLabel === '8 or more players' && n.props.accessibilityState)[0];
    expect(eight.props.accessibilityState.checked).toBe(true);
  });

  it('offers to set Players to the number of people playing, only while Players is on Any', async () => {
    const friend = (username: string) => ({ username, lastUpdated: null, fetchStatus: 'idle' as const, games: [] });
    useFriendsStore.setState({ friends: [friend('bob'), friend('ann')] });
    await render();
    const hint = '3 playing. Only games for 3?';
    expect(textOf(tree!)).not.toContain('playing. Only');
    await act(() => pressable(tree!, (l) => l === 'bob').props.onPress());
    await act(() => pressable(tree!, (l) => l === 'ann').props.onPress());
    expect(useFilterStore.getState().playerCount).toBeNull();
    expect(textOf(tree!)).toContain(hint);

    await act(() => pressable(tree!, (l) => l === hint).props.onPress());
    expect(useFilterStore.getState().playerCount).toBe(3);
    expect(textOf(tree!)).not.toContain('playing. Only');

    // One person playing: nothing to offer, whoever it is.
    await act(() => useFilterStore.getState().setPlayerCount(null));
    expect(textOf(tree!)).toContain(hint);
    await act(async () => {
      useFilterStore.setState({ meIsPlaying: false, playingFriends: ['bob'] });
    });
    expect(textOf(tree!)).not.toContain('playing. Only');
  });

  it('says how many games the BGG poll left out, and "Bring back" includes them until Players changes', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const disliked = [{ numPlayers: '4', best: 0, recommended: 0, notRecommended: 20 }];
    useCollectionStore.setState({ games: [game('1'), game('2', { playerPollData: disliked })] });
    await render();
    expect(textOf(tree!)).not.toContain('left out');
    await act(() => useFilterStore.getState().setPlayerCount(4));
    expect(textOf(tree!)).toContain('1 left out: not great with 4');
    expect(textOf(tree!)).toContain('Roll · 1 game');

    await act(() => pressable(tree!, (l) => l === 'Bring back').props.onPress());
    expect(textOf(tree!)).not.toContain('left out');
    expect(textOf(tree!)).toContain('Roll · 2 games');

    await act(() => useFilterStore.getState().setPlayerCount(3));
    expect(textOf(tree!)).not.toContain('left out');
    await act(() => useFilterStore.getState().setPlayerCount(4));
    expect(textOf(tree!)).toContain('1 left out: not great with 4');

    // Not on the folded result.
    await act(() => pressable(tree!, (l) => l.startsWith('Roll · ')).props.onPress());
    expect(textOf(tree!)).not.toContain('left out');
  });

  it('suggests one owned expansion on the result card (I17)', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    useCollectionStore.setState({
      games: [
        game('1', { title: 'Catan', expansionIds: ['5'] }),
        game('5', { title: 'Catan: Seafarers', isExpansion: true, parentGameId: '1' }),
      ],
    });
    await render();
    await act(() => pressable(tree!, (l) => l.startsWith('Roll · ')).props.onPress());
    expect(textOf(tree!)).toContain('Add Seafarers?');
  });

  it('shows no suggestion without owned expansions (I17)', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await render();
    await act(() => pressable(tree!, (l) => l.startsWith('Roll · ')).props.onPress());
    expect(textOf(tree!)).not.toContain('Add ');
  });

  describe('roll moment (I3)', () => {
    const shown = () => ['Game 1', 'Game 2'].filter((t) => textOf(tree!).includes(t));

    it('reveals a pick with a haptic, and "Not this one" rolls the other game', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      Haptics.impactAsync.mockClear();
      await render();
      await act(() => pressable(tree!, (l) => l.startsWith('Roll · ')).props.onPress());
      expect(shown()).toHaveLength(1);
      const first = shown()[0];
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);

      await act(() => pressable(tree!, (l) => l === 'Not this one').props.onPress());
      expect(shown()).toHaveLength(1);
      expect(shown()[0]).not.toBe(first);
      expect(Haptics.impactAsync).toHaveBeenCalledTimes(2);
      expect(textOf(tree!)).not.toContain('Seen everything');

      // Both seen (one vetoed): the session starts over, with a note.
      await act(() => pressable(tree!, (l) => l.startsWith('Roll again')).props.onPress());
      expect(textOf(tree!)).toContain('Seen everything, starting over');
    });

    it('a new pool starts a new session', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      await render();
      const roll = () => act(() => pressable(tree!, (l) => /Roll( again)? · /.test(l)).props.onPress());
      await roll();
      await roll();
      await roll();
      expect(textOf(tree!)).toContain('Seen everything, starting over');
      await act(() => useFilterStore.getState().setPlayerCount(2));
      expect(textOf(tree!)).not.toContain('Seen everything');
    });

    it('tumbles the dice for about 600 ms before the reveal', async () => {
      jest.useFakeTimers();
      try {
        jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
        await render();
        await act(() => pressable(tree!, (l) => l.startsWith('Roll · ')).props.onPress());
        expect(shown()).toHaveLength(0);
        await act(async () => {
          jest.advanceTimersByTime(1000);
        });
        expect(shown()).toHaveLength(1);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('seeing and hearing the result', () => {
    const roll = () => act(() => pressable(tree!, (l) => /^Roll( again)? · /.test(l)).props.onPress());
    const shown = () => ['Game 1', 'Game 2'].filter((t) => textOf(tree!).includes(t));
    // The two games on their own: 2 to 4 players, and solo.
    const rollGame1 = async () => {
      await act(() => useFilterStore.getState().setPlayerCount(3));
      await roll();
      expect(shown()).toEqual(['Game 1']);
    };

    beforeEach(() => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    });

    it('announces every rolled game', async () => {
      const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      await render();
      spy.mockClear();
      await rollGame1();
      expect(spy).toHaveBeenLastCalledWith('Rolled Game 1');
      await roll();
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('scrolls just enough to show a card that is cut off, and not when it fits', async () => {
      jest.useFakeTimers();
      try {
        const { ScrollView } = jest.requireActual('react-native');
        await render();
        const main = () => tree!.root.findAll((n) => (n as any).type === ScrollView && n.props.scrollEventThrottle === 16)[0] as any;
        const scrollTo = jest.fn();
        main().props.ref.current.scrollTo = scrollTo;
        const layout = (n: ReactTestInstance, y: number, height: number) =>
          act(() => n.props.onLayout({ nativeEvent: { layout: { x: 0, y, width: 320, height } } }));
        const card = () => tree!.root.findAll((n) => typeof n.props.onLayout === 'function' && /Tap for details/.test(text(n)) && !/Change/.test(text(n)))[0];
        await layout(main(), 0, 500);

        await roll();
        await layout(card(), 450, 170);
        expect(scrollTo).toHaveBeenCalledTimes(1);
        expect(scrollTo).toHaveBeenCalledWith({ y: 128, animated: false });

        // Scrolled there: the next roll already fits. Nothing is measured again
        // when the new card has the same size.
        await act(() => main().props.onScroll({ nativeEvent: { contentOffset: { y: 128 } } }));
        await roll();
        await act(() => { jest.advanceTimersByTime(200); });
        expect(scrollTo).toHaveBeenCalledTimes(1);

        // Scrolled back up: the same card is cut off again.
        await act(() => main().props.onScroll({ nativeEvent: { contentOffset: { y: 0 } } }));
        await roll();
        await act(() => { jest.advanceTimersByTime(200); });
        expect(scrollTo).toHaveBeenCalledTimes(2);
      } finally {
        jest.useRealTimers();
      }
    });

    const change = () => act(() => pressable(tree!, (l) => l === 'Change').props.onPress());

    it('folds the filters into one line after a roll, and "Change" opens them with the result kept', async () => {
      await render();
      expect(textOf(tree!)).toContain('Play Time');
      await act(() => useFilterStore.getState().setMaxTime(90));
      await rollGame1();
      expect(textOf(tree!)).toContain('3 players · up to 90 min · any weight');
      expect(textOf(tree!)).not.toContain('Play Time');
      expect(textOf(tree!)).toContain('2–4 players');

      await change();
      expect(textOf(tree!)).toContain('Play Time');
      expect(textOf(tree!)).not.toContain('any weight');
      expect(shown()).toEqual(['Game 1']);

      // The next roll folds them again.
      await roll();
      expect(textOf(tree!)).not.toContain('Play Time');
    });

    it('keeps the result when a filter rules it out, with the right count, until the next roll', async () => {
      await render();
      await rollGame1();
      await change();
      await act(() => useFilterStore.getState().setPlayerCount(1));
      expect(shown()).toEqual(['Game 1']);
      expect(textOf(tree!)).toContain('Roll again · 1 game');
      // The one match is another game, so there is something else to roll.
      expect(textOf(tree!)).toContain('Not this one');
      await act(() => useFilterStore.getState().setPlayerCount(6));
      expect(textOf(tree!)).toContain('No matches. Clear filters');
      expect(shown()).toEqual(['Game 1']);
      await act(() => useFilterStore.getState().setPlayerCount(1));
      await roll();
      expect(shown()).toEqual(['Game 2']);
      expect(textOf(tree!)).toContain('1 player · any length');
      expect(textOf(tree!)).not.toContain('Not this one');
    });

    it("offers no game of a friend who stopped playing in the next roll", async () => {
      useCollectionStore.setState({ games: [game('2', { minPlayers: 1, maxPlayers: 1 })] });
      useFriendsStore.setState({
        friends: [{ username: 'bob', lastUpdated: null, fetchStatus: 'idle', games: [game('1', { source: 'friend', friendUsername: 'bob' })] }],
      });
      await render();
      await act(() => pressable(tree!, (l) => l === 'bob').props.onPress());
      await rollGame1();
      expect(textOf(tree!)).toContain('You and bob · 3 players');
      await change();
      await act(() => useFilterStore.getState().setPlayerCount(null));
      await act(() => pressable(tree!, (l) => l === 'bob').props.onPress());
      expect(textOf(tree!)).toContain('Roll again · 1 game');
      await roll();
      expect(shown()).toEqual(['Game 2']);
    });

    it('keeps the result when a sync or logging a play changes things', async () => {
      await render();
      await rollGame1();
      await act(() => pressable(tree!, (l) => l === 'We played this').props.onPress());
      expect(shown()).toEqual(['Game 1']);
      await act(() => useCollectionStore.setState({ games: [game('2', { minPlayers: 1, maxPlayers: 1 })] }));
      expect(shown()).toEqual(['Game 1']);
    });
  });

  describe('roll style (B4)', () => {
    it('shows a tiny caption only when the roll leans', async () => {
      await render();
      expect(textOf(tree!)).not.toContain('Favoring');
      await act(() => useSettingsStore.setState({ rollStyle: 'topRated' }));
      expect(textOf(tree!)).toContain('Favoring top rated');
    });

    it('notes each roll for "Favor not rolled lately" and leans away from it', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      useRollHistoryStore.setState({ history: ['1'], loaded: true });
      useSettingsStore.setState({ rollStyle: 'notRolled' });
      const spy = jest.spyOn(Math, 'random').mockReturnValue(0.3);
      try {
        await render();
        await act(() => pressable(tree!, (l) => l.startsWith('Roll · ')).props.onPress());
      } finally {
        spy.mockRestore();
      }
      // Weights 0.1 and 1: a draw of 0.3 lands on game 2 (a plain random pick would be game 1).
      expect(textOf(tree!)).toContain('Game 2');
      expect(useRollHistoryStore.getState().history).toEqual(['2', '1']);
    });
  });

  describe('play log (B3)', () => {
    it('"We played this" logs a play with Undo for a few seconds', async () => {
      jest.useFakeTimers();
      try {
        jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
        await render();
        await act(() => pressable(tree!, (l) => l.startsWith('Roll · ')).props.onPress());
        await act(() => pressable(tree!, (l) => l === 'We played this').props.onPress());
        const id = Object.keys(usePlaysStore.getState().plays)[0];
        expect(usePlaysStore.getState().plays[id].count).toBe(1);
        expect(textOf(tree!)).toContain(`Logged a play of Game ${id}`);
        expect(textOf(tree!)).toContain('Played today ✓');
        expect(textOf(tree!)).not.toContain('We played this');

        await act(() => pressable(tree!, (l) => l === 'Undo').props.onPress());
        expect(usePlaysStore.getState().plays).toEqual({});
        expect(textOf(tree!)).toContain('We played this');
        expect(textOf(tree!)).not.toContain('Logged a play');

        await act(() => pressable(tree!, (l) => l === 'We played this').props.onPress());
        await act(async () => {
          jest.advanceTimersByTime(5100);
        });
        expect(textOf(tree!)).not.toContain('Logged a play');
        expect(usePlaysStore.getState().plays[id].count).toBe(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('"Go with it and log a play" from Roll 3 logs the winner', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      useCollectionStore.setState({
        games: [game('1', { title: 'Azul', minPlayers: 1 }), game('2', { title: 'Catan', minPlayers: 1 }), game('3', { title: 'Root', minPlayers: 1 })],
      });
      await render();
      await act(() => pressable(tree!, (l) => l === 'Roll 3 and vote').props.onPress());
      await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Fewer players' && n.props.onPress)[0].props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('Start voting')).props.onPress());
      await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Heart Catan' && n.props.onPress)[0].props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('See the winner')).props.onPress());
      await act(() => pressable(tree!, (l) => l === 'Go with it and log a play').props.onPress());
      expect(usePlaysStore.getState().plays['2'].count).toBe(1);
      expect(textOf(tree!)).toContain('Logged a play of Catan');
    });
  });

  describe('Roll 3 and vote', () => {
    it('opens the vote sheet and puts the winner on the result card', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      useCollectionStore.setState({
        games: [game('1', { title: 'Azul', minPlayers: 1 }), game('2', { title: 'Catan', minPlayers: 1 }), game('3', { title: 'Root', minPlayers: 1 })],
      });
      await render();
      await act(() => pressable(tree!, (l) => l === 'Roll 3 and vote').props.onPress());
      expect(textOf(tree!)).toContain('How many players?');
      await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Fewer players' && n.props.onPress)[0].props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('Start voting')).props.onPress());
      await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Heart Catan' && n.props.onPress)[0].props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('See the winner')).props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('Go with Catan')).props.onPress());
      expect(textOf(tree!)).not.toContain("Tonight's pick");
      expect(textOf(tree!)).toContain('Tap for details');
      expect(textOf(tree!)).toContain('Catan');
    });

    it("rates the winner for the number that voted, not the Players filter", async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      const playerPollData = [
        { numPlayers: '2', best: 1, recommended: 4, notRecommended: 40 },
        { numPlayers: '1', best: 40, recommended: 4, notRecommended: 1 },
      ];
      useFilterStore.setState({ playerCount: 2, playerCountManual: true, includePollLeftOut: true });
      useCollectionStore.setState({
        games: ['1', '2', '3'].map((id) => game(id, { title: `Game ${id}`, minPlayers: 1, playerPollData })),
      });
      await render();
      await act(() => pressable(tree!, (l) => l === 'Roll 3 and vote').props.onPress());
      await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Fewer players' && n.props.onPress)[0].props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('Start voting')).props.onPress());
      await act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Heart Game 2' && n.props.onPress)[0].props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('See the winner')).props.onPress());
      await act(() => pressable(tree!, (l) => l.includes('Go with Game 2')).props.onPress());
      expect(textOf(tree!)).toContain('Best with 1');
      expect(textOf(tree!)).not.toContain('Not great with 2');
    });

    it('the result card has a share button', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      const { Share } = jest.requireActual('react-native');
      const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
      await render();
      await act(() => pressable(tree!, (l) => /Roll( again)? · /.test(l)).props.onPress());
      const share = tree!.root.findAll((n) => /^Share Game [12]$/.test(n.props.accessibilityLabel ?? '') && n.props.onPress)[0];
      await act(() => share.props.onPress());
      expect(spy).toHaveBeenCalledWith({ message: expect.stringMatching(/^Tonight: Game [12]\n/) });
      spy.mockRestore();
    });

    it('is hidden with fewer than two games to pick from', async () => {
      useCollectionStore.setState({ games: [game('1')] });
      await render();
      expect(textOf(tree!)).not.toContain('Roll 3 and vote');
    });
  });

  describe('Roll 3 and vote: number of players', () => {
    const press = (label: string) =>
      act(() => tree!.root.findAll((n) => n.props.accessibilityLabel === label && !!n.props.onPress)[0].props.onPress());
    const open = () => act(() => pressable(tree!, (l) => l === 'Roll 3 and vote').props.onPress());
    const button = (l: string) => act(() => pressable(tree!, (t) => t === l).props.onPress());
    const inVote = () =>
      [...new Set(
        tree!.root
          .findAll((n) => /^Heart /.test(n.props.accessibilityLabel ?? '') && !!n.props.onPress)
          .map((n) => (n.props.accessibilityLabel as string).slice('Heart '.length))
      )].sort();
    const friend = (username: string, games: ReturnType<typeof game>[] = []) => ({
      username, lastUpdated: null, fetchStatus: 'idle' as const,
      games: games.map((g) => ({ ...g, source: 'friend' as const, friendUsername: username })),
    });
    const pick = async (...names: string[]) => {
      for (const name of names) await act(() => pressable(tree!, (l) => l === name).props.onPress());
    };

    it('asks it with friends picked, starting on 2, and never names the turns after them', async () => {
      useCollectionStore.setState({ games: [game('1'), game('2')] });
      useFriendsStore.setState({ friends: [friend('bob'), friend('ann')] });
      await render();
      await pick('bob', 'ann');
      await open();
      expect(useFilterStore.getState().playerCount).toBeNull();
      expect(textOf(tree!)).toContain('How many players?');
      expect(textOf(tree!)).toContain('2 games for 2 players');
      await button('Start voting');
      expect(textOf(tree!)).toContain("Player 1's turn");
      expect(textOf(tree!)).toContain('Player 1 of 2.');
      expect(textOf(tree!)).not.toContain('Your turn');
      await press('Heart Game 1');
      await button('Next player');
      expect(textOf(tree!)).toContain('Pass the phone to Player 2');
      expect(textOf(tree!)).not.toContain('Pass the phone to bob');
      expect(textOf(tree!)).not.toContain('Pass the phone to ann');
      await button("I'm Player 2, show me");
      expect(textOf(tree!)).toContain("Player 2's turn");
    });

    it('starts on the Players filter, not on how many are picked', async () => {
      useCollectionStore.setState({ games: [game('1'), game('2')] });
      useFriendsStore.setState({ friends: [friend('bob'), friend('ann')] });
      await render();
      await pick('bob', 'ann');
      await act(() => useFilterStore.getState().setPlayerCount(4));
      await open();
      expect(textOf(tree!)).toContain('2 games for 4 players');
      await button('Start voting');
      expect(textOf(tree!)).toContain('Player 1 of 4.');
    });

    it('draws only games that play with the chosen number, friends\' games included', async () => {
      useCollectionStore.setState({
        games: [game('1', { title: 'Azul' }), game('2', { title: 'Catan' }), game('3', { title: 'Root', maxPlayers: 6 })],
      });
      useFriendsStore.setState({
        friends: [friend('bob', [game('4', { title: 'Wingspan', maxPlayers: 5 }), game('5', { title: 'Patchwork', maxPlayers: 2 })])],
      });
      await render();
      await pick('bob');
      await open();
      for (let i = 0; i < 3; i++) await press('More players');
      expect(textOf(tree!)).toContain('2 games for 5 players');
      await button('Start voting');
      expect(inVote()).toEqual(['Root', 'Wingspan']);
    });

    it('takes the "8+" filter as exactly 8 in the sheet', async () => {
      useCollectionStore.setState({
        games: [
          game('1', { title: 'Party', minPlayers: 10, maxPlayers: 20 }),
          game('2', { title: 'Werewolf', maxPlayers: 10 }),
          game('3', { title: 'Codenames', maxPlayers: 8 }),
        ],
      });
      await render();
      await press('8 or more players');
      expect(textOf(tree!)).toContain('Roll · 3 games');
      await open();
      expect(textOf(tree!)).toContain('2 games for 8 players');
      await button('Start voting');
      expect(inVote()).toEqual(['Codenames', 'Werewolf']);
    });

    it('keeps brought-back games at the filter\'s count only', async () => {
      const disliked = ['3', '4'].map((numPlayers) => ({ numPlayers, best: 0, recommended: 0, notRecommended: 20 }));
      useCollectionStore.setState({
        games: [game('1', { title: 'Azul' }), game('2', { title: 'Catan', playerPollData: disliked })],
      });
      await render();
      await act(() => useFilterStore.getState().setPlayerCount(4));
      await button('Bring back');
      await open();
      expect(textOf(tree!)).toContain('2 games for 4 players');
      await press('Fewer players');
      expect(textOf(tree!)).toContain('1 game for 3 players');
      await press('More players');
      expect(textOf(tree!)).toContain('2 games for 4 players');
      await press('Fewer players');
      await button('Start voting');
      expect(inVote()).toEqual(['Azul']);
    });
  });
});
