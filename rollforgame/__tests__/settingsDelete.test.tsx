/**
 * Settings "Delete all my data" confirm flow and privacy link (review
 * findings M19 and H5), adapted from the independent review's tests: a sync
 * running at Delete is cancelled rather than waited for, and the privacy
 * link is "coming soon" until its URL is set.
 */
import React from 'react';
import { Alert, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SettingsScreen from '@/app/(tabs)/settings';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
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

type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[]; type: unknown };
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

const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
async function pressText(tree: ReactTestRenderer, label: string) {
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n) === label);
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  await act(async () => hits[hits.length - 1].props.onPress());
}

let tree: ReactTestRenderer | null = null;
async function render() {
  await act(async () => {
    tree = create(<SettingsScreen />);
  });
  return tree!;
}

const appKeys = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('@rfg/'));

beforeEach(async () => {
  jest.restoreAllMocks();
  mockRouter.replace.mockReset();
  await AsyncStorage.clear();
  await AsyncStorage.setItem('@rfg/settings', JSON.stringify({ bggUsername: 'sam' }));
  await AsyncStorage.setItem('@rfg/v2/collection/sam/meta', '{}');
  await AsyncStorage.setItem('@rfg/manualAdds', '{}');
  await act(async () => {
    useSettingsStore.setState({ bggUsername: 'sam' });
    useCollectionStore.setState({ games: [game('13')], fetchStatus: 'success', activeUser: 'sam' });
    useFriendsStore.setState({ friends: [] });
  });
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = null;
});

describe('D: confirm flow', () => {
  it('nothing is read or removed before the user confirms, and Cancel deletes nothing', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const multiRemove = jest.spyOn(AsyncStorage, 'multiRemove');
    const clear = jest.spyOn(AsyncStorage, 'clear');
    const getAllKeys = jest.spyOn(AsyncStorage, 'getAllKeys');
    multiRemove.mockClear();
    clear.mockClear();
    getAllKeys.mockClear();
    const t = await render();
    await pressText(t, 'Delete all my data');
    expect(multiRemove).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(getAllKeys).not.toHaveBeenCalled();
    const cancel = alert.mock.calls[0][2]!.find((b) => b.text === 'Cancel')!;
    expect(cancel.style).toBe('cancel');
    await act(async () => {
      cancel.onPress?.();
    });
    expect(multiRemove).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().bggUsername).toBe('sam');
    expect(useCollectionStore.getState().games).toHaveLength(1);
    expect((await appKeys()).sort()).toEqual(['@rfg/manualAdds', '@rfg/settings', '@rfg/v2/collection/sam/meta']);
  });

  it('a sync that started while the Alert was open does not stop the delete, and writes nothing back', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const t = await render();
    await pressText(t, 'Delete all my data');
    // e.g. app came back to the foreground with the Alert open: backgroundRefresh starts a sync
    await act(async () => useCollectionStore.setState({ fetchStatus: 'loading' }));
    const del = alert.mock.calls[0][2]!.find((b) => b.text === 'Delete')!;
    await act(async () => {
      await del.onPress!();
    });
    expect(useSettingsStore.getState().bggUsername).toBe('');
    expect(useCollectionStore.getState().fetchStatus).toBe('idle');
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(await appKeys()).toEqual([]);
  });

  it('on failure shows an error, stays on Settings and does not navigate', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('disk'));
    const t = await render();
    await pressText(t, 'Delete all my data');
    const del = alert.mock.calls[0][2]!.find((b) => b.text === 'Delete')!;
    await act(async () => {
      await del.onPress!();
    });
    expect(alert.mock.calls[1][0]).toBe("Couldn't delete everything");
    expect(mockRouter.replace).not.toHaveBeenCalled();
    // Data still on disk although the screen now looks empty:
    expect(useSettingsStore.getState().bggUsername).toBe('');
    expect(JSON.parse((await AsyncStorage.getItem('@rfg/settings'))!).bggUsername).toBe('sam');
  });

  it('after a successful delete the username field is empty', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const t = await render();
    await pressText(t, 'Delete all my data');
    const del = alert.mock.calls[0][2]!.find((b) => b.text === 'Delete')!;
    await act(async () => {
      await del.onPress!();
    });
    const inputs = t.root.findAll((n) => typeof n.props.onChangeText === 'function' && 'value' in n.props);
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs[0].props.value).toBe('');
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(await appKeys()).toEqual([]);
  });
});

describe('D: privacy policy link', () => {
  afterEach(() => {
    mockPrivacyUrl = null;
  });

  it('is "coming soon" and not tappable while the URL is unset', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    open.mockClear();
    const t = await render();
    await expect(pressText(t, 'Privacy policy')).rejects.toThrow('Nothing to press');
    expect(t.root.findAll((n) => text(n) === 'Privacy policy (coming soon)').length).toBeGreaterThan(0);
    expect(open).not.toHaveBeenCalled();
  });

  it('once set, opens that https URL in the system browser', async () => {
    mockPrivacyUrl = 'https://rollforgame.app/privacy';
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    open.mockClear();
    const t = await render();
    await pressText(t, 'Privacy policy');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toBe('https://rollforgame.app/privacy');
  });
});
