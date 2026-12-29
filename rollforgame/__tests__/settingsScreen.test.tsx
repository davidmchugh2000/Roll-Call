import React from 'react';
import { Alert, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SettingsScreen from '@/app/(tabs)/settings';
import { DELETE_ALL_MESSAGE } from '@/stores/deleteAllData';
import { useBggPlaysStore } from '@/stores/bggPlaysStore';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
// The real value is null until the policy is hosted; tests set either.
let mockPrivacyUrl: string | null = null;
jest.mock('@/services/links', () => ({
  get PRIVACY_POLICY_URL() {
    return mockPrivacyUrl;
  },
}));
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '9.8.7' } },
}));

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
async function pressText(tree: ReactTestRenderer, label: string) {
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n) === label);
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  await act(async () => hits[hits.length - 1].props.onPress());
}

let tree: ReactTestRenderer | null = null;
const collection = useCollectionStore.getState();
const friendsInitial = useFriendsStore.getState();

async function render() {
  await act(async () => {
    tree = create(<SettingsScreen />);
  });
  return tree!;
}
const press = (label: string) => {
  const hits = tree!.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).startsWith(label));
  return act(() => hits[hits.length - 1].props.onPress());
};

beforeEach(() => {
  useCollectionStore.setState(collection, true);
  useFriendsStore.setState(friendsInitial, true);
  useSettingsStore.setState({ bggUsername: 'me' });
});
afterEach(async () => {
  await act(() => tree?.unmount());
  tree = null;
  jest.restoreAllMocks();
});

describe('Settings screen', () => {
  it('picks a roll style in Roll Settings (B4)', async () => {
    useSettingsStore.setState({ rollStyle: 'random' });
    await render();
    expect(textOf(tree!)).toContain('Roll style');
    expect(textOf(tree!)).toContain('Every game that matches is equally likely.');
    const chip = tree!.root.findAll((n) => n.props.accessibilityLabel === 'Roll style: Favor unplayed' && n.props.onPress)[0];
    await act(() => chip.props.onPress());
    expect(useSettingsStore.getState().rollStyle).toBe('unplayed');
    expect(textOf(tree!)).toContain("Games you haven't logged a play of come up most");
  });

  it('Use my BGG plays is on by default, saves, and Force sync reads the plays after the collection', async () => {
    expect(useSettingsStore.getInitialState().useBggPlays).toBe(true);
    const calls: string[] = [];
    const plays = useBggPlaysStore.getState();
    useBggPlaysStore.setState({ refresh: async (force) => void calls.push(`plays ${!!force}`) });
    useCollectionStore.setState({ syncCollection: async () => void calls.push('collection') });
    await render();
    const toggle = () => tree!.root.findAll((n) => n.props.accessibilityLabel === 'Use my BGG plays' && typeof n.props.onValueChange === 'function')[0];
    expect(toggle().props.value).toBe(true);
    await act(async () => toggle().props.onValueChange());
    expect(useSettingsStore.getState().useBggPlays).toBe(false);
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).useBggPlays).toBe(false);
    await act(async () => toggle().props.onValueChange());
    calls.length = 0;
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await press('Force sync collection');
    await act(async () => (alert.mock.calls[0][2] as { text: string; onPress?: () => void }[]).find((b) => b.text === 'Sync')!.onPress!());
    expect(calls).toEqual(['collection', 'plays true']);
    useBggPlaysStore.setState(plays, true);
  });

  it('the Not Recommended threshold is one adjustable control for screen readers (I1)', async () => {
    useSettingsStore.setState({ notRecommendedThreshold: 55 });
    await render();
    const slider = () => tree!.root.findAll((n) => n.props.testID === 'threshold-slider' && n.props.accessibilityRole === 'adjustable')[0];
    expect(slider().props.accessibilityLabel).toBe('Skip games people dislike at your player count');
    expect(slider().props.accessibilityValue).toMatchObject({ now: 55, text: '55%' });
    await act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(useSettingsStore.getState().notRecommendedThreshold).toBe(60);
    await act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(useSettingsStore.getState().notRecommendedThreshold).toBe(60);
    await act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(useSettingsStore.getState().notRecommendedThreshold).toBe(55);
  });

  it('shows the app version from the app config (Q11)', async () => {
    await render();
    expect(textOf(tree!)).toContain('Roll For Game v9.8.7');
  });

  it('says "Force sync", not "Clear Cache", and syncs when confirmed (Q11)', async () => {
    const sync = jest.fn();
    useCollectionStore.setState({ syncCollection: sync });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render();
    await press('Force sync collection');
    expect(alert.mock.calls[0][0]).toBe('Force sync');
    const buttons = alert.mock.calls[0][2]!;
    buttons.find((b) => b.text === 'Sync')!.onPress!();
    expect(sync).toHaveBeenCalledWith('me', true);
    expect(textOf(tree!)).not.toContain('Clear Cache');
  });

  it('Force sync does nothing without a username, and says so', async () => {
    useSettingsStore.setState({ bggUsername: '' });
    await render();
    const row = tree!.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).startsWith('Force sync'));
    expect(row[row.length - 1].props.disabled).toBe(true);
    expect(textOf(tree!)).toContain('Needs a BGG username');
  });

  it('says how long ago the last sync was in friendly units (P7)', async () => {
    useCollectionStore.setState({ lastUpdated: Date.now() - 143 * 60000 });
    await render();
    expect(textOf(tree!)).toContain('Last synced 2 h ago');
    expect(textOf(tree!)).not.toContain('143');
  });

  it('restores every hidden friend game at once (P10)', async () => {
    const restore = jest.fn();
    useFriendsStore.setState({
      restoreFriendGame: restore,
      removedFriendGames: {
        bob: [game('1', { source: 'friend', friendUsername: 'bob' })],
        ann: [game('2', { source: 'friend', friendUsername: 'ann' }), game('3', { source: 'friend', friendUsername: 'ann' })],
      },
    });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render();
    await press('Hidden friend games (3)');
    await press('Restore all');
    alert.mock.calls[0][2]!.find((b) => b.text === 'Restore all')!.onPress!();
    expect(restore.mock.calls).toEqual([['bob', '1'], ['ann', '2'], ['ann', '3']]);
  });
});

describe('Settings: hidden games', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useCollectionStore.setState({
      games: [game('1')],
      blacklistedIds: ['5'],
      blacklistedGames: { '5': game('5', { title: 'Azul' }) },
      removedIds: ['6', '13', '99999999'],
      removedGames: { '6': game('6', { title: 'Wingspan' }) },
    });
  });
  const shown = () => useCollectionStore.getState().games.map((g) => g.title);
  const hiddenLeft = () => [...useCollectionStore.getState().blacklistedIds, ...useCollectionStore.getState().removedIds];
  const restore = (title: string) =>
    act(async () => tree!.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === `Restore ${title}`)[0].props.onPress());

  it('lists games hidden now and removed earlier by name, each with Restore', async () => {
    await render();
    await press('Hidden games (4)');
    for (const name of ['Azul', 'Wingspan', 'Catan', 'Game 99999999']) expect(textOf(tree!)).toContain(name);
    await restore('Wingspan');
    await restore('Azul');
    await restore('Catan');
    expect(shown()).toEqual(['Game 1', 'Wingspan', 'Azul', 'Catan']);
    expect(hiddenLeft()).toEqual(['99999999']);
  });

  it('restores all of them at once, after asking', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render();
    await press('Hidden games (4)');
    await press('Restore all hidden games');
    await act(async () => alert.mock.calls[0][2]!.find((b) => b.text === 'Restore all')!.onPress!());
    expect(shown().sort()).toEqual(['Azul', 'Catan', 'Game 1', 'Game 99999999', 'Wingspan']);
    expect(hiddenLeft()).toEqual([]);
    expect(textOf(tree!)).not.toContain('Hidden games');
  });
});

describe('Settings: accessibility', () => {
  it('hidden-game headers say whether they are open, and Restore names the game', async () => {
    useFriendsStore.setState({
      removedFriendGames: { bob: [game('1', { title: 'Azul', source: 'friend', friendUsername: 'bob' })] },
    });
    await render();
    const header = () =>
      tree!.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).startsWith('Hidden friend games (1)'))[0];
    expect(header().props).toMatchObject({ accessibilityRole: 'button', accessibilityState: { expanded: false } });
    await act(() => header().props.onPress());
    expect(header().props.accessibilityState).toEqual({ expanded: true });
    const restore = tree!.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === 'Restore Azul');
    expect(restore[0].props.accessibilityRole).toBe('button');
  });

  it("uses the app's Toggle for the deal switches", async () => {
    useSettingsStore.setState({ dealsLocalOnly: false });
    await render();
    const sw = () =>
      tree!.root.findAll((n) => n.props.accessibilityLabel === 'Only stores in my country' && n.props.accessibilityRole === 'switch')[0];
    await act(() => sw().props.onPress());
    expect(useSettingsStore.getState().dealsLocalOnly).toBe(true);
  });
});

describe('Settings: privacy and data', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    mockRouter.replace.mockReset();
    await AsyncStorage.clear();
    await act(async () => {
      useSettingsStore.setState({ bggUsername: 'sam' });
      useCollectionStore.setState({ games: [game('13')], fetchStatus: 'success', activeUser: 'sam' });
      useFriendsStore.setState({ friends: [] });
    });
  });

  describe('Settings: privacy policy', () => {
    afterEach(() => {
      mockPrivacyUrl = null;
    });

    it('opens the privacy policy URL from one constant once it is set', async () => {
      mockPrivacyUrl = 'https://rollforgame.app/privacy';
      const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
      const t = await render();
      await pressText(t, 'Privacy policy');
      expect(open).toHaveBeenCalledWith('https://rollforgame.app/privacy');
      expect(textOf(t)).not.toContain('coming soon');
    });

    it('while the URL is not set, says "coming soon" and opens nothing (H5)', async () => {
      mockPrivacyUrl = null;
      const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
      open.mockClear(); // Linking.openURL is already a mock in jest-expo
      const t = await render();
      expect(textOf(t)).toContain('Privacy policy (coming soon)');
      const tappable = t.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).startsWith('Privacy policy'));
      expect(tappable).toEqual([]);
      expect(open).not.toHaveBeenCalled();
    });
  });

  describe('Settings: delete all my data', () => {
    it('asks first, and Cancel keeps everything', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const t = await render();
      await pressText(t, 'Delete all my data');
      expect(alert).toHaveBeenCalledTimes(1);
      const [title, message, buttons] = alert.mock.calls[0];
      expect(title).toBe('Delete all my data?');
      expect(message).toBe(DELETE_ALL_MESSAGE);
      expect(buttons!.map((b) => b.text)).toEqual(['Cancel', 'Delete']);
      expect(buttons![1].style).toBe('destructive');
      expect(useSettingsStore.getState().bggUsername).toBe('sam');
    });

    it('Delete clears the phone and goes to first-run setup', async () => {
      await AsyncStorage.setItem('@rfg/settings', JSON.stringify({ bggUsername: 'sam' }));
      await AsyncStorage.setItem('@rfg/v2/collection/sam/meta', '{}');
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const t = await render();
      await pressText(t, 'Delete all my data');
      const buttons = alert.mock.calls[0][2]!;
      await act(async () => {
        await buttons[1].onPress!();
      });
      expect(useSettingsStore.getState().bggUsername).toBe('');
      expect(useCollectionStore.getState().games).toEqual([]);
      expect((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('@rfg/'))).toEqual([]);
      expect(mockRouter.replace).toHaveBeenCalledWith('/');
    });

    it('deletes even while a sync is running: the sync is cancelled, not waited for (M19)', async () => {
      await act(async () => useCollectionStore.setState({ fetchStatus: 'loading' }));
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const t = await render();
      await pressText(t, 'Delete all my data');
      expect(alert.mock.calls[0][0]).toBe('Delete all my data?');
      await act(async () => {
        await alert.mock.calls[0][2]![1].onPress!();
      });
      expect(useSettingsStore.getState().bggUsername).toBe('');
      expect(useCollectionStore.getState().fetchStatus).toBe('idle');
    });
  });
});
