import React from 'react';
import { Text } from 'react-native';
import RollScreen from '@/app/(tabs)/index';
import CollectionScreen from '@/app/(tabs)/collection';
import FriendsScreen from '@/app/(tabs)/friends';
import { Chip } from '@/components/Chip';
import { Toggle } from '@/components/Toggle';
import { IconButton, hitSlopFor } from '@/components/IconButton';
import { TIME_STEPS, TimeRangeSlider, stepTimeRange, timeRangeText } from '@/components/TimeRangeSlider';
import { stepSliderValue } from '@/components/StepSlider';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFilterStore } from '@/stores/filterStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));

type ReactTestInstance = { type: unknown; props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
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

/** The host element a screen reader sees, found by its accessibility label. */
function byLabel(tree: ReactTestRenderer, label: string): ReactTestInstance {
  const hits = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label);
  if (!hits.length) throw new Error(`Nothing labelled "${label}"`);
  return hits[0];
}

/** Hit area of a host element in points (size from style plus hitSlop). */
function reaches44(n: ReactTestInstance, w: number, h: number) {
  const s = n.props.hitSlop ?? {};
  expect(w + (s.left ?? 0) + (s.right ?? 0)).toBeGreaterThanOrEqual(44);
  expect(h + (s.top ?? 0) + (s.bottom ?? 0)).toBeGreaterThanOrEqual(44);
}

afterEach(async () => {
  for (const t of trees.splice(0)) await act(() => t.unmount());
});

describe('shared controls', () => {
  it('Chip exposes role, label and checked/selected state', async () => {
    const onPress = jest.fn();
    const tree = await render(
      <>
        <Chip label="Heavy" selected accessibilityLabel="Heavy complexity" onPress={onPress} />
        <Chip label="2" role="radio" selected={false} accessibilityLabel="2 players" onPress={onPress} />
        <Chip label="On" role="switch" selected accessibilityLabel="Include expansions" onPress={onPress} />
        <Chip label="Any" role="button" disabled onPress={onPress} />
      </>
    );
    const heavy = byLabel(tree, 'Heavy complexity');
    expect(heavy.props.accessibilityRole).toBe('checkbox');
    expect(heavy.props.accessibilityState).toMatchObject({ checked: true });
    const two = byLabel(tree, '2 players');
    expect(two.props.accessibilityRole).toBe('radio');
    expect(two.props.accessibilityState).toMatchObject({ checked: false, selected: false });
    expect(byLabel(tree, 'Include expansions').props.accessibilityState).toMatchObject({ checked: true });
    // The visible label doubles as the accessibility label.
    expect(byLabel(tree, 'Any').props.accessibilityState).toMatchObject({ disabled: true });
    // About 30 pt tall drawn, 44 pt to the finger.
    reaches44(heavy, 44, 30);
  });

  it('Toggle is a labelled switch with checked state and a 44 pt target', async () => {
    const onValueChange = jest.fn();
    const tree = await render(<Toggle value={false} accessibilityLabel="Include Catan in rolls" onValueChange={onValueChange} />);
    const sw = byLabel(tree, 'Include Catan in rolls');
    expect(sw.props.accessibilityRole).toBe('switch');
    expect(sw.props.accessibilityState).toMatchObject({ checked: false });
    reaches44(sw, 42, 24);
  });

  it('IconButton is a labelled button whose hit area is at least 44 pt', async () => {
    const tree = await render(
      <IconButton accessibilityLabel="Remove bob" onPress={jest.fn()} size={24}>
        <Text>✕</Text>
      </IconButton>
    );
    const btn = byLabel(tree, 'Remove bob');
    expect(btn.props.accessibilityRole).toBe('button');
    reaches44(btn, 24, 24);
    expect(hitSlopFor(50)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });
});

describe('play time range for screen readers', () => {
  const last = TIME_STEPS.length - 1;
  it('increment and decrement move the longest time, custom actions the shortest', () => {
    expect(stepTimeRange(0, last, 'decrement')).toEqual([0, last - 1]);
    expect(stepTimeRange(0, last, 'increment')).toEqual([0, last]);
    expect(stepTimeRange(0, 3, 'longerMinimum')).toEqual([1, 3]);
    expect(stepTimeRange(0, 3, 'shorterMinimum')).toEqual([0, 3]);
    // The ends never cross.
    expect(stepTimeRange(3, 3, 'decrement')).toEqual([3, 3]);
    expect(stepTimeRange(3, 3, 'longerMinimum')).toEqual([3, 3]);
  });

  it('says the range in words', () => {
    expect(timeRangeText(0, last)).toBe('Any length');
    expect(timeRangeText(0, 5)).toBe('Up to 2 hours');
    expect(timeRangeText(1, last)).toBe('At least 30 minutes');
    expect(timeRangeText(2, 4)).toBe('45 minutes to 90 minutes');
    expect(timeRangeText(3, 3)).toBe('1 hour to 1 hour');
  });
});

describe('step slider and label sizes', () => {
  it('stepSliderValue moves one step and stays in range', () => {
    expect(stepSliderValue(40, 'increment', 20, 60, 5)).toBe(45);
    expect(stepSliderValue(60, 'increment', 20, 60, 5)).toBe(60);
    expect(stepSliderValue(20, 'decrement', 20, 60, 5)).toBe(20);
    expect(stepSliderValue(40, 'activate', 20, 60, 5)).toBe(40);
  });

  it('play time labels are at least 12 pt', async () => {
    const tree = await render(<TimeRangeSlider minTime={0} maxTime={240} onChange={() => {}} />);
    const sizes = tree.root
      .findAll((n) => n.type === 'Text')
      .map((n) => [n.props.style].flat().reduce((size: number | undefined, st: any) => st?.fontSize ?? size, undefined));
    expect(sizes.length).toBe(TIME_STEPS.length);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(12);
  });
});

describe('play time label positions', () => {
  it('centers every label over its slider step, one step wide', async () => {
    const tree = await render(<TimeRangeSlider minTime={0} maxTime={240} onChange={() => {}} />);
    const labels = tree.root.findAll((n) => n.type === 'Text').map((n) => n.props.style);
    const step = 100 / (TIME_STEPS.length - 1);
    labels.forEach((style, i) => {
      expect(parseFloat(style.width)).toBeCloseTo(step);
      expect(parseFloat(style.left) + parseFloat(style.width) / 2).toBeCloseTo(i * step);
      expect(style.textAlign).toBe('center');
    });
  });
});

describe('screens', () => {
  const collection = useCollectionStore.getState();
  const friendsInitial = useFriendsStore.getState();
  beforeEach(() => {
    useFilterStore.getState().resetFilters();
    useSettingsStore.setState({ bggUsername: 'me' });
    useCollectionStore.setState(collection, true);
    useFriendsStore.setState(friendsInitial, true);
    useCollectionStore.setState({
      games: [game('1', { title: 'Catan', mechanisms: ['Trading'] }), game('2', { title: 'Azul', enabled: false })],
      fetchStatus: 'success',
    });
    useFriendsStore.setState({
      friends: [{ username: 'bob', lastUpdated: null, fetchStatus: 'idle', games: [game('9', { title: 'Root', source: 'friend', friendUsername: 'bob' })] }],
    });
  });

  it('Roll: filters, play time and the Roll button are announced', async () => {
    const tree = await render(<RollScreen />);
    expect(byLabel(tree, 'Any number of players').props.accessibilityState).toMatchObject({ checked: true });
    await act(() => useFilterStore.getState().setPlayerCount(3));
    expect(byLabel(tree, '3 players').props.accessibilityState).toMatchObject({ checked: true });
    expect(byLabel(tree, 'Any number of players').props.accessibilityState).toMatchObject({ checked: false });
    expect(byLabel(tree, 'bob is playing').props.accessibilityRole).toBe('checkbox');
    expect(byLabel(tree, 'Heavy complexity').props.accessibilityRole).toBe('checkbox');
    expect(byLabel(tree, 'Include expansions').props.accessibilityRole).toBe('switch');

    const time = byLabel(tree, 'Play time');
    expect(time.props.accessibilityRole).toBe('adjustable');
    expect(time.props.accessibilityValue).toEqual({ text: 'Any length' });
    await act(() => time.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(useFilterStore.getState().maxTime).toBe(360);
    expect(byLabel(tree, 'Play time').props.accessibilityValue).toEqual({ text: 'Up to 6 hours' });

    const roll = tree.root.findAll((n) => typeof n.type === 'string' && /^Roll, \d+ games?$/.test(n.props.accessibilityLabel ?? ''))[0];
    expect(roll.props.accessibilityRole).toBe('button');
  });

  it('Collection: toggles, the filter button, sort chips and the + button are labelled', async () => {
    const tree = await render(<CollectionScreen />);
    const catan = byLabel(tree, 'Include Catan in rolls');
    expect(catan.props.accessibilityRole).toBe('switch');
    expect(catan.props.accessibilityState).toMatchObject({ checked: true });
    expect(byLabel(tree, 'Include Azul in rolls').props.accessibilityState).toMatchObject({ checked: false });
    expect(byLabel(tree, 'Enable all games').props.accessibilityState).toMatchObject({ checked: false });
    const filter = byLabel(tree, 'Sort and filter');
    expect(filter.props.accessibilityRole ?? 'button').toBe('button');
    await act(() => (filter.props.onPress ?? filter.props.onClick)());
    expect(byLabel(tree, 'Sort by name').props.accessibilityState).toMatchObject({ checked: true });
    expect(byLabel(tree, 'Sort by weight').props.accessibilityRole).toBe('radio');
    expect(byLabel(tree, 'Add a custom game').props.accessibilityRole).toBe('button');
  });

  it('Friends: remove, sync and game toggles are labelled', async () => {
    const tree = await render(<FriendsScreen />);
    expect(byLabel(tree, 'Remove bob').props.accessibilityRole).toBe('button');
    expect(byLabel(tree, 'Sync bob').props.accessibilityRole).toBe('button');
    const view = byLabel(tree, "View 1 of bob's games");
    expect(view.props.accessibilityState).toMatchObject({ expanded: false });
    await act(() => view.props.onClick());
    expect(byLabel(tree, "Include all of bob's games").props.accessibilityRole).toBe('switch');
    expect(tree.root.findAll((n) => n.props.children === 'Enable all').length).toBeGreaterThan(0);
    expect(byLabel(tree, 'Include Root in rolls').props.accessibilityState).toMatchObject({ checked: true });
    expect(byLabel(tree, 'Hide Root').props.accessibilityRole).toBe('button');
  });

  it('Friends: pull to refresh syncs every friend (P1)', async () => {
    const syncAll = jest.fn(() => Promise.resolve());
    await act(() => useFriendsStore.setState({ syncAllFriends: syncAll }));
    const tree = await render(<FriendsScreen />);
    const pull = tree.root.findAll((n) => n.props.accessibilityLabel === 'Pull to sync all friends')[0];
    await act(() => pull.props.onRefresh());
    expect(syncAll).toHaveBeenCalledWith(true);
  });
});
