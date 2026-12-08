import React from 'react';
import RollScreen from '@/app/(tabs)/index';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFilterStore } from '@/stores/filterStore';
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


import { deleteAllMyData } from '@/stores/deleteAllData';

let tree: ReactTestRenderer | null = null;
async function render() {
  await act(async () => {
    tree = create(<RollScreen />);
  });
  return tree!;
}

afterEach(async () => {
  await act(() => tree?.unmount());
  tree = null;
});

describe('D: Roll screen after Delete all my data', () => {
  it('does not keep showing a game from the deleted collection once a new user is set up', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    useSettingsStore.setState({ bggUsername: 'me' });
    useCollectionStore.setState({ games: [game('1', { title: 'Old Game A' }), game('2', { title: 'Old Game B' })], fetchStatus: 'success' });
    await render();
    await act(() => pressable(tree!, (l) => l.startsWith('Roll 🎲')).props.onPress());
    expect(/Old Game [AB]/.test(textOf(tree!))).toBe(true);

    await act(async () => {
      await deleteAllMyData();
    });
    // Roll tab stays mounted (bottom tabs); first-run setup is shown
    expect(textOf(tree!)).not.toMatch(/Old Game/);

    // New user set up via Settings (no inline-setup auto roll)
    await act(async () => {
      useSettingsStore.setState({ bggUsername: 'kim' });
      useCollectionStore.setState({ games: [game('50', { title: 'New Game' })], fetchStatus: 'success', activeUser: 'kim' });
    });
    expect(textOf(tree!)).not.toMatch(/Old Game/);
  });
});
