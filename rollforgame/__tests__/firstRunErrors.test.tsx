import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as api from '@/services/bggApi';
import RollScreen from '@/app/(tabs)/index';
import SettingsScreen from '@/app/(tabs)/settings';
import { loadCollection, saveCollection } from '@/services/cache';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { colItem, game, thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/bggApi', () => ({
  ...jest.requireActual('@/services/bggApi'),
  fetchCollection: jest.fn(),
  fetchExpansions: jest.fn(),
  fetchThingDetails: jest.fn(),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1' } } }));
const { AccessibilityInfo } = require('react-native');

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
const host = (tree: ReactTestRenderer, label: string) => {
  const hit = tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label)[0];
  if (!hit) throw new Error(`Nothing labelled "${label}"`);
  return hit;
};
const pressText = (tree: ReactTestRenderer, label: string) => {
  const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n) === label);
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  return hits[hits.length - 1].props.onPress();
};

let tree: ReactTestRenderer | null = null;
const mocked = api as jest.Mocked<typeof api>;
const initial = useCollectionStore.getState();
const store = () => useCollectionStore.getState();
const noUser = () => new api.BGGError('BGG error: Invalid username specified', 200);
const offline = () => new api.BGGError('Network request failed', undefined, true);

async function render(el: React.ReactElement) {
  await act(async () => {
    tree = create(el);
  });
}
async function firstRun(username: string) {
  await render(<RollScreen />);
  await act(() => host(tree!, 'BoardGameGeek username').props.onChangeText(username));
  await act(async () => pressText(tree!, 'Go'));
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  useCollectionStore.setState(initial, true);
  useFriendsStore.setState({ friends: [] });
  useSettingsStore.setState({ bggUsername: '' });
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockImplementation(async (ids) => ids.map((id) => thingItem(id)));
});
afterEach(async () => {
  await act(() => tree?.unmount());
  tree = null;
});

describe('a first sync that fails', () => {
  it('says BGG has no such user, without Retry, and keeps the name for editing', async () => {
    mocked.fetchCollection.mockRejectedValue(noUser());
    await firstRun('colector');
    expect(textOf(tree!)).toContain('BGG has no user called colector.');
    expect(textOf(tree!)).not.toContain('Retry');
    await act(async () => pressText(tree!, 'Change username'));
    expect(host(tree!, 'BoardGameGeek username').props.value).toBe('colector');
  });

  it("says when BGG can't be reached, with Retry", async () => {
    mocked.fetchCollection.mockRejectedValue(offline());
    await firstRun('collector');
    expect(textOf(tree!)).toContain("Can't reach BoardGameGeek.");
    expect(textOf(tree!)).toContain('Retry');
    expect(textOf(tree!)).not.toContain('Network request failed');
  });

  it('gives up early only while nothing is saved', async () => {
    mocked.fetchCollection.mockRejectedValue(offline());
    await store().syncCollection('alice', true);
    expect(mocked.fetchCollection.mock.calls[0][1]?.giveUpAfterMs).toBe(12000);
    await saveCollection('alice', [game('1')]);
    await store().syncCollection('alice', true);
    expect(mocked.fetchCollection.mock.calls[1][1]?.giveUpAfterMs).toBeUndefined();
  });
});

describe('leaving a first sync that is still running', () => {
  it('goes back to the username, and the old answer changes nothing when it arrives', async () => {
    let answer!: (items: ReturnType<typeof colItem>[]) => void;
    mocked.fetchCollection.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await firstRun('colector');
    expect(textOf(tree!)).toContain('Loading colector’s collection…');
    await act(async () => pressText(tree!, 'Change username'));
    expect(host(tree!, 'BoardGameGeek username').props.value).toBe('colector');
    expect(mocked.fetchCollection.mock.calls[0][1]?.isCancelled?.()).toBe(true);

    await act(async () => answer([colItem('1')]));
    expect(store().games).toEqual([]);
    expect(store().fetchStatus).toBe('idle');
    expect(await loadCollection('colector')).toBeNull();

    // The same name again starts a new sync instead of joining the old one.
    mocked.fetchCollection.mockResolvedValue([colItem('2')]);
    await act(async () => pressText(tree!, 'Go'));
    expect(store().games.map((g) => g.bggId)).toEqual(['2']);
  });
});

describe('changing a working username in Settings', () => {
  beforeEach(async () => {
    await saveCollection('collector', [game('1')]);
    await store().loadFromCache('collector');
    useSettingsStore.setState({ bggUsername: 'collector' });
  });
  const change = async (username: string) => {
    await render(<SettingsScreen />);
    const input = tree!.root.findAll((n) => n.props.placeholder === 'your-bgg-username' && typeof n.props.onChangeText === 'function')[0];
    await act(() => input.props.onChangeText(username));
    await act(async () => pressText(tree!, 'Save & sync'));
  };

  it.each([
    ['BGG has no user called colector.', noUser],
    ["Can't reach BoardGameGeek.", offline],
  ])('keeps the current one when the new one does not load: %s', async (message, error) => {
    mocked.fetchCollection.mockRejectedValue(error());
    await change('colector');
    expect(textOf(tree!)).toContain(message);
    expect(textOf(tree!)).toContain('Still using collector.');
    expect(useSettingsStore.getState().bggUsername).toBe('collector');
    expect(store().games.map((g) => g.bggId)).toEqual(['1']);
    expect(store().fetchStatus).toBe('idle');
  });

  it('switches once BGG has sent the new collection', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('2')]);
    await change('sam');
    expect(useSettingsStore.getState().bggUsername).toBe('sam');
    expect((await loadCollection('sam'))?.map((g) => g.bggId)).toEqual(['2']);
  });
});
