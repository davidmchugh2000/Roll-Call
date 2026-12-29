import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RollScreen from '@/app/(tabs)/index';
import { syncProgressText } from '@/components/Onboarding';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useFilterStore } from '@/stores/filterStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));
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
async function render() {
  await act(async () => {
    tree = create(<RollScreen />);
  });
  return tree!;
}

const collection = useCollectionStore.getState();
const sync = jest.fn();

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  useFilterStore.getState().resetFilters();
  useSettingsStore.setState({ bggUsername: '' });
  useFriendsStore.setState({ friends: [] });
  useCollectionStore.setState(collection, true);
  sync.mockReset();
  // The real sync talks to BGG; the tests drive the store by hand.
  sync.mockImplementation(() => {
    useCollectionStore.setState({ fetchStatus: 'loading', syncProgress: { step: 'collection' } });
    return Promise.resolve();
  });
  useCollectionStore.setState({ syncCollection: sync });
});

afterEach(async () => {
  await act(() => tree?.unmount());
  tree = null;
});

describe('progress wording', () => {
  it('names each step, including BGG preparing the collection (202)', () => {
    expect(syncProgressText(null, 'sam').title).toBe('Loading sam’s collection…');
    expect(syncProgressText({ step: 'collection' }, 'sam').title).toBe('Loading sam’s collection…');
    expect(syncProgressText({ step: 'queued' }, 'sam').title).toBe('BGG is preparing your collection…');
    expect(syncProgressText({ step: 'details', done: 40, total: 120 }, 'sam')).toEqual({
      title: 'Getting game details…',
      detail: '40 of 120 games',
    });
  });
});

describe('inline onboarding on Roll (I4)', () => {
  it('asks for the username in place, with Go disabled until one is typed', async () => {
    await render();
    const text = textOf(tree!);
    expect(text).toContain("What's your BoardGameGeek username?");
    expect(text).not.toContain('Go to Settings');
    expect(host(tree!, 'Go').props.accessibilityState).toMatchObject({ disabled: true });
    await act(() => host(tree!, 'BoardGameGeek username').props.onChangeText('  sam '));
    expect(host(tree!, 'Go').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('says what BoardGameGeek is, and offers Search to people without an account', async () => {
    await render();
    expect(textOf(tree!)).toContain('BoardGameGeek (BGG) is a free website');
    await act(() => pressText(tree!, 'No BGG account? Add games yourself'));
    expect(mockPush).toHaveBeenCalledWith('/search');
  });

  it('with no username, rolls from games added by hand, and says nothing about syncing', async () => {
    useCollectionStore.setState({ games: [game('1', { title: 'Catan' })], fetchStatus: 'error' });
    await render();
    const text = textOf(tree!);
    expect(text).not.toContain("What's your BoardGameGeek username?");
    expect(text).not.toContain("Couldn't sync");
    await act(() => pressText(tree!, 'Roll · 1 game'));
    expect(textOf(tree!)).toContain('Catan');
    expect(sync).not.toHaveBeenCalled();
  });

  it("with no username, a friend's games are enough to skip the username screen", async () => {
    useFriendsStore.setState({ friends: [{ username: 'pal', games: [game('2')], lastUpdated: 1, fetchStatus: 'success' }] } as never);
    await render();
    expect(textOf(tree!)).not.toContain("What's your BoardGameGeek username?");
    expect(textOf(tree!)).toContain("Who's playing");
  });

  it('Go saves the username, syncs, shows progress through a 202, then lands on the first roll', async () => {
    await render();
    await act(() => host(tree!, 'BoardGameGeek username').props.onChangeText('sam'));
    await act(() => pressText(tree!, 'Go'));
    expect(useSettingsStore.getState().bggUsername).toBe('sam');
    expect(sync).toHaveBeenCalledWith('sam', true);
    expect(textOf(tree!)).toContain('Loading sam’s collection…');

    await act(() => useCollectionStore.setState({ syncProgress: { step: 'queued' } }));
    expect(textOf(tree!)).toContain('BGG is preparing your collection…');
    expect(textOf(tree!)).toContain('We’ll keep checking');

    await act(() => useCollectionStore.setState({ syncProgress: { step: 'details', done: 20, total: 40 } }));
    expect(textOf(tree!)).toContain('20 of 40 games');

    await act(() =>
      useCollectionStore.setState({
        games: [game('1', { title: 'Catan' })],
        fetchStatus: 'success',
        syncProgress: null,
      })
    );
    const text = textOf(tree!);
    expect(text).toContain('Catan');
    expect(text).toContain('Tap for details');
    expect(text).toContain('Roll again · 1 game');
  });

  it('does not roll by itself on a normal sync', async () => {
    useSettingsStore.setState({ bggUsername: 'sam' });
    useCollectionStore.setState({ games: [game('1', { title: 'Catan' })], fetchStatus: 'loading' });
    await render();
    await act(() => useCollectionStore.setState({ fetchStatus: 'success' }));
    expect(textOf(tree!)).not.toContain('Tap for details');
  });

  it('on a failed first sync offers Retry and a way back to the username field', async () => {
    await render();
    await act(() => host(tree!, 'BoardGameGeek username').props.onChangeText('nobody'));
    await act(() => pressText(tree!, 'Go'));
    await act(() =>
      useCollectionStore.setState({ fetchStatus: 'error', errorMessage: 'BGG error: Invalid username specified', syncProgress: null })
    );
    expect(textOf(tree!)).toContain("Couldn't load collection");
    await act(() => pressText(tree!, 'Change username'));
    expect(useSettingsStore.getState().bggUsername).toBe('');
    expect(textOf(tree!)).toContain("What's your BoardGameGeek username?");
  });
});
