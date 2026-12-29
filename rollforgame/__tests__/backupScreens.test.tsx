/** Settings' Backup card, the first screen's link, and the screen that asks before restoring. */
import React from 'react';
import { Alert, Platform, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RestoreScreen from '@/app/restore';
import { BackupSection } from '@/components/BackupSection';
import { InlineSetup } from '@/components/Onboarding';
import { TOO_BIG } from '@/services/backup';
import * as backupStore from '@/stores/backup';
import { useBackupStore } from '@/stores/backup';
import { useFriendsStore } from '@/stores/friendsStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
// Restoring starts a sync; its retries would keep Jest open.
jest.mock('@/services/bggApi', () => ({
  ...jest.requireActual('@/services/bggApi'),
  fetchCollection: () => Promise.reject(new Error('offline')),
  fetchExpansions: () => Promise.reject(new Error('offline')),
}));
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

// The phone's files, picker and share sheet.
const mockFiles = new Map<string, string>();
const mockPhone = { pick: null as null | { uri: string }, size: null as number | null };
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    get exists() {
      return [...mockFiles.keys()].some((k) => k.startsWith(`${this.uri}/`));
    }
    create() {}
    delete() {
      for (const k of [...mockFiles.keys()]) if (k.startsWith(`${this.uri}/`)) mockFiles.delete(k);
    }
  }
  class File {
    uri: string;
    constructor(folder: string | Directory, name?: string) {
      this.uri = name ? `${(folder as Directory).uri}/${name}` : (folder as string);
    }
    get size() {
      return mockPhone.size ?? mockFiles.get(this.uri)?.length ?? 0;
    }
    create() {
      mockFiles.set(this.uri, '');
    }
    write(text: string) {
      mockFiles.set(this.uri, text);
    }
    async text() {
      return mockFiles.get(this.uri)!;
    }
    delete() {
      mockFiles.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { cache: 'file:///cache' } };
});
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => (mockPhone.pick ? { canceled: false, assets: [mockPhone.pick] } : { canceled: true, assets: null })),
}));
const mockShareAsync = jest.fn(async (_uri: string, _options: object) => undefined);
jest.mock('expo-sharing', () => ({ shareAsync: (uri: string, options: object) => mockShareAsync(uri, options) }));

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

let tree: ReactTestRenderer | null = null;
const render = async (el: React.ReactElement) => {
  await act(async () => {
    tree = create(el);
  });
};
function screenText(): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) walk((n as { children: unknown }).children);
  };
  walk(tree!.toJSON());
  return out.join(' ').replace(/\s+/g, ' ');
}
const textIn = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(textIn).join(''));
async function press(label: string) {
  const hits = tree!.root.findAll(
    (n) => typeof n.props.onPress === 'function' && !n.props.disabled && (n.props.accessibilityLabel === label || textIn(n) === label)
  );
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  await act(async () => {
    await hits[hits.length - 1].props.onPress();
  });
}

const FILE = JSON.stringify({
  app: 'roll-for-game',
  version: 1,
  savedAt: new Date(new Date().getFullYear(), 11, 29).getTime(),
  device: 'iPhone',
  data: {
    plays: { '13': { count: 42, last: 5, recent: [5] } },
    ownPrices: { '13': { amount: 3, currency: 'USD', at: 1 } },
    friends: ['sam', 'priya'],
    settings: { bggUsername: 'alice' },
  },
});
const pickable = (text: string, size: number | null = null) => {
  mockFiles.set('file:///cache/DocumentPicker/1.json', text);
  mockPhone.pick = { uri: 'file:///cache/DocumentPicker/1.json' };
  mockPhone.size = size;
};
const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });

beforeEach(async () => {
  jest.restoreAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  Object.values(mockRouter).forEach((f) => 'mockClear' in f && (f as jest.Mock).mockClear());
  mockShareAsync.mockClear();
  mockFiles.clear();
  mockPhone.pick = null;
  mockPhone.size = null;
  setOS('ios');
  await AsyncStorage.clear();
  useBackupStore.setState({ picked: null, lastSaved: null });
  useSettingsStore.setState({ bggUsername: '', loaded: true });
  usePlaysStore.setState({ plays: {}, loaded: true });
  useFriendsStore.setState({ friends: [] });
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = null;
});

describe('Save a copy', () => {
  it('says the file is not encrypted, shares one file and notes the date', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
    await AsyncStorage.setItem('@rfg/plays', '{"v":1,"games":{"13":{"count":1,"last":5,"recent":[5]}}}');
    await render(<BackupSection />);
    expect(screenText()).toContain("the BGG usernames used on this phone and your friends' usernames in one file");
    expect(screenText()).toContain('not encrypted');
    expect(screenText()).not.toContain('Last copy saved');
    await press('Save a copy');
    const [uri] = [...mockFiles.keys()];
    expect(uri).toMatch(/^file:\/\/\/cache\/copies\/Roll For Game \d{4}-\d\d-\d\d\.json$/);
    expect(share).toHaveBeenCalledWith({ url: uri });
    expect(JSON.parse(mockFiles.get(uri)!)).toMatchObject({ app: 'roll-for-game', data: { plays: { '13': { count: 1 } } } });
    expect(screenText()).toContain('Last copy saved');
    expect(Number(await AsyncStorage.getItem('@rfg/lastCopySaved'))).toBeGreaterThan(0);
  });

  it('notes no date when the share sheet is closed on iPhone', async () => {
    jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.dismissedAction });
    await render(<BackupSection />);
    await press('Save a copy');
    expect(screenText()).not.toContain('Last copy saved');
    expect(await AsyncStorage.getItem('@rfg/lastCopySaved')).toBeNull();
  });

  it('shares the file on Android, notes no date, and keeps only the newest copy', async () => {
    setOS('android');
    mockFiles.set('file:///cache/copies/old.json', 'x');
    await render(<BackupSection />);
    await press('Save a copy');
    expect(mockShareAsync).toHaveBeenCalledWith(expect.stringContaining('Roll For Game'), expect.objectContaining({ mimeType: 'application/json' }));
    expect([...mockFiles.keys()]).toHaveLength(1);
    // Android doesn't say whether the copy was saved.
    expect(screenText()).not.toContain('Last copy saved');
    expect(await AsyncStorage.getItem('@rfg/lastCopySaved')).toBeNull();
  });

  it('asks before leaving a damaged part out', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
    await AsyncStorage.setItem('@rfg/plays', '{broken');
    let answer = 'Cancel';
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons!.find((b) => b.text === answer)!.onPress!());
    await render(<BackupSection />);
    await press('Save a copy');
    expect(alert.mock.calls[0][1]).toContain('plays');
    expect(share).not.toHaveBeenCalled();
    answer = 'Save the rest';
    await press('Save a copy');
    expect(share).toHaveBeenCalledTimes(1);
  });

  it('says why when there is no copy', async () => {
    jest.spyOn(Share, 'share').mockRejectedValue(new Error('no sheet'));
    await render(<BackupSection />);
    await press('Save a copy');
    expect(screenText()).toContain("The copy couldn't be saved. Try again.");
    expect(screenText()).not.toContain('Last copy saved');
  });
});

describe('Restore from a copy', () => {
  it.each([
    ['Settings', <BackupSection key="s" />],
    ['the first screen', <InlineSetup key="i" onSubmit={() => undefined} onAddYourself={() => undefined} />],
  ])('opens the preview from %s, and removes the picker’s own copy', async (_where, el) => {
    pickable(FILE);
    await render(el);
    await press('Restore from a copy');
    expect(mockRouter.push).toHaveBeenCalledWith('/restore');
    expect(useBackupStore.getState().picked!.data.friends).toEqual(['sam', 'priya']);
    expect(mockFiles.size).toBe(0);
    // Nothing is written before Restore is tapped.
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it('does nothing when the picker is closed', async () => {
    await render(<BackupSection />);
    await press('Restore from a copy');
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(screenText()).not.toContain('Nothing was changed');
  });

  it.each([
    ['is not ours', '{"a":1}', null, "isn't a Roll For Game copy"],
    ['is much too big, without reading it', FILE, 2_000_000_000, TOO_BIG],
  ])('says why when the file %s', async (_what, text, size, message) => {
    pickable(text, size);
    await render(<BackupSection />);
    await press('Restore from a copy');
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(screenText()).toContain(message);
  });
});

describe('the restore screen', () => {
  const open = async () => {
    useBackupStore.setState({ picked: backupStore.readCopy(FILE) });
    await render(<RestoreScreen />);
  };

  it('shows what is in the copy; Cancel changes nothing', async () => {
    await open();
    const shown = screenText();
    expect(shown).toContain('Restore this copy?');
    expect(shown).toContain('Saved December 29 from an iPhone');
    expect(shown).toMatch(/Plays 42 Your prices 1 Game preferences 0 Games you added 0 Hidden games 0 Friends 2 Settings and theme Yes/);
    expect(shown).toContain('For prices, the newer one is kept.');
    expect(shown).toContain("the copy wins, even where the phone's are newer");
    expect(shown).toContain('Your BGG collection loads by itself.');
    expect(shown).not.toContain('Switch to');
    await press('Cancel');
    expect(mockRouter.back).toHaveBeenCalled();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  const toggle = () => tree!.root.findAll((n) => n.props.accessibilityRole === 'switch' && n.props.accessibilityLabel === 'Switch to alice')[0];

  it.each([
    [false, 'bob', 'Those under alice wait', 'still bob'],
    [true, 'alice', 'Those under bob wait', 'now alice'],
  ])('with another BGG username on the phone, switching (%s) leaves it on %s', async (on, username, waiting, now) => {
    await AsyncStorage.setItem('@rfg/settings', '{"bggUsername":"bob"}');
    useSettingsStore.setState({ bggUsername: 'bob' });
    // Both friends are here already, so only another username has something to load.
    await AsyncStorage.setItem('@rfg/friends', '[{"username":"Sam"},{"username":"priya"}]');
    await useFriendsStore.getState().loadFriends();
    await open();
    expect(toggle().props.accessibilityState.checked).toBe(false);
    if (on) await press('Switch to alice');
    expect(toggle().props.accessibilityState.checked).toBe(on);
    expect(screenText()).toContain(waiting);
    expect(screenText().includes('Your BGG collection loads by itself.')).toBe(on);
    await press('Restore');
    expect(useSettingsStore.getState().bggUsername).toBe(username);
    expect(screenText()).toContain(`Your BGG username is ${now}.`);
    expect(screenText().includes('Collections from BGG are loading')).toBe(on);
  });

  it('offers no switch when the phone has the same username', async () => {
    useSettingsStore.setState({ bggUsername: 'Alice' });
    await open();
    expect(screenText()).not.toContain('Switch to');
    expect(screenText()).not.toContain('collection loads');
  });

  it('restores, then says it is done', async () => {
    await open();
    await press('Restore');
    expect(screenText()).toContain('Copy restored');
    expect(usePlaysStore.getState().plays['13'].count).toBe(42);
    await press('Done');
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('says what went wrong and can try again', async () => {
    await open();
    const mock = AsyncStorage.multiSet as jest.Mock;
    const real = mock.getMockImplementation()!;
    mock.mockImplementationOnce(() => Promise.reject(new Error('disk full')));
    await press('Restore');
    expect(screenText()).toContain('Your data is as it was');
    mock.mockImplementation(real);
    await press('Restore');
    expect(screenText()).toContain('Copy restored');
  });

  it('opened by a link with no copy picked, it says where to pick one', async () => {
    await render(<RestoreScreen />);
    expect(screenText()).toContain('No copy to restore');
  });
});
