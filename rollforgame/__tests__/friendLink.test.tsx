import React from 'react';
import FriendLinkScreen from '@/app/friend/[name]';
import FriendsScreen from '@/app/(tabs)/friends';
import { friendDeepLink, friendLinkStatus, friendShareMessage, parseFriendParam } from '@/services/friendLink';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => false) };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { extractExpoPathFromURL } = require('expo-router/build/fork/extractPathFromURL') as {
  extractExpoPathFromURL: (prefixes: string[], url: string) => string;
};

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
const press = async (tree: ReactTestRenderer, label: string) => {
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && (text(n) === label || n.props.accessibilityLabel === label));
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  await act(async () => hits[0].props.onPress());
};

const trees: ReactTestRenderer[] = [];
async function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(el);
  });
  trees.push(tree);
  return tree;
}

const friend = (username: string) => ({ username, games: [], lastUpdated: null, fetchStatus: 'idle' as const });

describe('friend links', () => {
  it('builds a link Expo Router opens on the friend route', () => {
    expect(friendDeepLink('sam')).toBe('rollforgame://friend/sam');
    expect(friendDeepLink(' Big Sam ')).toBe('rollforgame://friend/Big%20Sam');
    expect(extractExpoPathFromURL([], friendDeepLink('sam'))).toBe('friend/sam');
    expect(friendShareMessage('sam')).toContain('rollforgame://friend/sam');
    expect(friendShareMessage('sam')).toContain('My BGG username is sam');
  });

  it('reads the username from the route, decoded and checked', () => {
    expect(parseFriendParam('sam')).toBe('sam');
    expect(parseFriendParam('Big%20Sam')).toBe('Big Sam');
    expect(parseFriendParam(' a.b_c-d ')).toBe('a.b_c-d');
    expect(parseFriendParam(['sam', 'x'])).toBe('sam');
    expect(parseFriendParam('100%')).toBeNull();
    expect(parseFriendParam('')).toBeNull();
    expect(parseFriendParam('   ')).toBeNull();
    expect(parseFriendParam('<script>')).toBeNull();
    expect(parseFriendParam('x'.repeat(51))).toBeNull();
    expect(parseFriendParam(undefined)).toBeNull();
  });

  it('knows an invalid name, yourself and a friend already added', () => {
    const ctx = { friends: [friend('Sam')], myUsername: 'Me' };
    expect(friendLinkStatus('%%', ctx)).toEqual({ kind: 'invalid' });
    expect(friendLinkStatus('me', ctx)).toEqual({ kind: 'self', name: 'me' });
    expect(friendLinkStatus('sam', ctx)).toEqual({ kind: 'already', name: 'Sam' });
    expect(friendLinkStatus('alex', ctx)).toEqual({ kind: 'ask', name: 'alex' });
    expect(friendLinkStatus('alex', { friends: [], myUsername: '' })).toEqual({ kind: 'ask', name: 'alex' });
  });
});

describe('the friend link screen', () => {
  const addFriend = jest.fn();
  beforeEach(() => {
    Object.values(mockRouter).forEach((f) => f.mockClear());
    mockRouter.canGoBack.mockReturnValue(false);
    addFriend.mockReset();
    useFriendsStore.setState({ friends: [friend('Sam')], addFriend });
    useSettingsStore.setState({ bggUsername: 'me' });
  });
  afterEach(async () => {
    await act(async () => trees.splice(0).forEach((t) => t.unmount()));
  });

  it('asks, adds with the Friends flow, then shows Friends', async () => {
    addFriend.mockResolvedValue(undefined);
    mockParams = { name: 'alex' };
    const tree = await render(<FriendLinkScreen />);
    expect(textOf(tree)).toContain('Add alex as a friend?');
    await press(tree, 'Add alex');
    expect(addFriend).toHaveBeenCalledWith('alex');
    expect(mockRouter.replace).toHaveBeenCalledWith('/friends');
  });

  it('Cancel goes back, or home when opened from cold', async () => {
    mockParams = { name: 'alex' };
    const tree = await render(<FriendLinkScreen />);
    await press(tree, 'Cancel');
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    mockRouter.canGoBack.mockReturnValue(true);
    await press(tree, 'Cancel');
    expect(mockRouter.back).toHaveBeenCalled();
    expect(addFriend).not.toHaveBeenCalled();
  });

  it('says when adding failed and offers a retry', async () => {
    addFriend.mockRejectedValueOnce(new Error('not found')).mockResolvedValueOnce(undefined);
    mockParams = { name: 'nobody' };
    const tree = await render(<FriendLinkScreen />);
    await press(tree, 'Add nobody');
    expect(textOf(tree)).toContain("Couldn't add nobody");
    await press(tree, 'Try again');
    expect(addFriend).toHaveBeenCalledTimes(2);
    expect(mockRouter.replace).toHaveBeenCalledWith('/friends');
  });

  it('a friend already added is not added again', async () => {
    mockParams = { name: 'sam' };
    const tree = await render(<FriendLinkScreen />);
    expect(textOf(tree)).toContain('Sam is already a friend');
    await press(tree, 'Go to Friends');
    expect(mockRouter.replace).toHaveBeenCalledWith('/friends');
    expect(addFriend).not.toHaveBeenCalled();
  });

  it('turns away a bad link and your own name', async () => {
    mockParams = { name: '%%%' };
    expect(textOf(await render(<FriendLinkScreen />))).toContain("That friend link doesn't work");
    mockParams = { name: 'ME' };
    expect(textOf(await render(<FriendLinkScreen />))).toContain("That's you");
    expect(addFriend).not.toHaveBeenCalled();
  });

  it('Friends shares my username as a link', async () => {
    const { Share } = jest.requireActual('react-native');
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const tree = await render(<FriendsScreen />);
    await press(tree, 'Share my username');
    expect(spy).toHaveBeenCalledWith({ message: expect.stringContaining('rollforgame://friend/me') });
    spy.mockRestore();
  });

  it('Friends hides the share icon without a username', async () => {
    useSettingsStore.setState({ bggUsername: '' });
    const tree = await render(<FriendsScreen />);
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Share my username')).toHaveLength(0);
  });
});
