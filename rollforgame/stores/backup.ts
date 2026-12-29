import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { create } from 'zustand';
import type { GameEntry, GamePref } from '@/types/bgg';
import {
  BackupError,
  backupFileName,
  backupText,
  mergeBackup,
  parseBackup,
  type Backup,
  type BackupData,
  type UserGames,
} from '@/services/backup';
import { applyAppIcon, themeIcon } from '@/services/appIcon';
import { KEYS, loadFriendCollection, overlayKey, saveFriendCollection } from '@/services/cache';
import { dataEpoch, isCurrentEpoch, startNewDataEpoch } from '@/services/dataEpoch';
import { OWN_PRICES_KEY, parseOwnPrices } from '@/services/ownPrices';
import { MAX_PLAYED_GAMES, parsePlays, PLAYS_KEY } from '@/services/plays';
import { isPlainObject, logFailure, parseSaved } from '@/services/safeStorage';
import { useCollectionStore } from '@/stores/collectionStore';
import { FRIENDS_KEY, savedFriendNames, useFriendsStore } from '@/stores/friendsStore';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { useBggPlaysStore } from '@/stores/bggPlaysStore';
import { usePlaysStore } from '@/stores/playsStore';
import { STORAGE_KEY as SETTINGS_KEY, useSettingsStore } from '@/stores/settingsStore';
import { THEME_STORAGE_KEY, useThemeStore } from '@/stores/themeStore';
import { isThemeChoice } from '@/theme/themes';

/**
 * "Save a copy" and "Restore from a copy" (Settings, and the first screen):
 * reads and writes what services/backup.ts puts in a file. Nothing here
 * touches the network; the file goes where the person sends it.
 */

/** When a copy was last saved (ms), where the phone says so (not on Android). About this phone, so not in the copy itself. */
export const LAST_COPY_KEY = '@rfg/lastCopySaved';

type BackupState = {
  /** The copy picked, while app/restore.tsx asks about it. */
  picked: Backup | null;
  lastSaved: number | null;
  loadLastSaved: () => Promise<void>;
  noteSaved: (at: number) => Promise<void>;
};

export const useBackupStore = create<BackupState>((set) => ({
  picked: null,
  lastSaved: null,
  loadLastSaved: async () => {
    const epoch = dataEpoch();
    const at = Number(await AsyncStorage.getItem(LAST_COPY_KEY).catch(() => null));
    if (at > 0 && isCurrentEpoch(epoch)) set({ lastSaved: at });
  },
  noteSaved: async (at) => {
    set({ lastSaved: at });
    await logFailure('Saving the date of the last copy', () => AsyncStorage.setItem(LAST_COPY_KEY, String(at)));
  },
}));

/** Every saved setting with its default. New settings join the copy by themselves, unless listed in NOT_COPIED (services/backup.ts). */
export function settingDefaults(): Record<string, unknown> {
  const { loaded: _loaded, unsaved: _unsaved, ...state } = useSettingsStore.getInitialState();
  return Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'));
}

const USER_KEY = /^@rfg\/user\/([^/]+)\/(?:manualAdds|removedIds)$/;
const isList = (v: unknown): v is unknown[] => Array.isArray(v);

type OnPhone = {
  data: BackupData;
  /** Parts whose saved text is damaged, as shown to the person. */
  damaged: string[];
  /** The saved text by key, as it was read. */
  raw: Map<string, string | null>;
};

/**
 * Reads everything a copy holds from the phone. Rejects when any of it can't
 * be read, so a failed read never passes for "nothing saved".
 */
async function readPhone(): Promise<OnPhone> {
  const epoch = dataEpoch();
  const raw = new Map<string, string | null>();
  const damaged = new Set<string>();
  const read = async <T>(key: string, part: string, isValid: (v: unknown) => boolean): Promise<T | null> => {
    const text = await AsyncStorage.getItem(key);
    raw.set(key, text);
    const value = await parseSaved<T>(key, text, isValid, epoch);
    if (text !== null && value === null) damaged.add(part);
    return value;
  };
  const readUser = async (username: string): Promise<UserGames> => ({
    username,
    added: (await read<Record<string, GameEntry>>(overlayKey('manualAdds', username), 'games you added', isPlainObject)) ?? {},
    removedIds: (await read<string[]>(overlayKey('removedIds', username), 'hidden games', isList)) ?? [],
  });

  const names = new Set<string>(['']);
  for (const key of await AsyncStorage.getAllKeys()) {
    const user = USER_KEY.exec(key)?.[1];
    if (user) names.add(decodeURIComponent(user));
  }
  const [plays, prices, gamePrefs, hiddenIds, hiddenGames, enabledStates, friends, removedFriendGames, settings, theme, legacy, ...userGames] =
    await Promise.all([
      read<object>(PLAYS_KEY, 'plays', isPlainObject),
      read<{ games: unknown }>(OWN_PRICES_KEY, 'your prices', (v) => isPlainObject(v) && isPlainObject(v.games)),
      read<Record<string, GamePref>>(KEYS.gamePrefs, 'game preferences', isPlainObject),
      read<string[]>(KEYS.blacklist, 'hidden games', isList),
      read<Record<string, GameEntry>>(KEYS.blacklistInfo, 'hidden games', isPlainObject),
      read<Record<string, boolean>>(KEYS.enabledStates, 'on/off switches', isPlainObject),
      read<unknown[]>(FRIENDS_KEY, 'friends', isList),
      read<Record<string, GameEntry[]>>(KEYS.removedFriendGames, 'hidden friend games', isPlainObject),
      read<Record<string, unknown>>(SETTINGS_KEY, 'settings', isPlainObject),
      read<{ state: { choice: unknown } }>(THEME_STORAGE_KEY, 'theme', (v) => isPlainObject(v) && isPlainObject(v.state)),
      // Custom games from version 1.1, on a phone where they never moved (loadOverlays moves them).
      read<GameEntry[]>(KEYS.legacyCustomGames, 'games you added', isList),
      ...[...names].map(readUser),
    ]);
  for (const g of legacy ?? []) if (g && typeof g.bggId === 'string') userGames[0].added[g.bggId] ??= g;
  const known = settingDefaults();
  return {
    raw,
    damaged: [...damaged],
    data: {
      plays: plays ? parsePlays(raw.get(PLAYS_KEY) ?? null) : {},
      ownPrices: parseOwnPrices(prices?.games),
      gamePrefs: gamePrefs ?? {},
      userGames,
      hiddenIds: hiddenIds ?? [],
      hiddenGames: hiddenGames ?? {},
      enabledStates: enabledStates ?? {},
      friends: savedFriendNames(friends),
      removedFriendGames: Object.entries(removedFriendGames ?? {}).flatMap(([username, games]) => (Array.isArray(games) ? [{ username, games }] : [])),
      settings: Object.fromEntries(Object.entries(settings ?? {}).filter(([key]) => Object.prototype.hasOwnProperty.call(known, key))),
      theme: isThemeChoice(theme?.state.choice) ? theme.state.choice : null,
    },
  };
}

/** Tries again to read what couldn't be read at launch, which also saves changes made since. */
async function finishLoading(): Promise<void> {
  const settings = useSettingsStore.getState();
  if (!settings.loaded) await settings.loadSettings();
  await Promise.all([usePlaysStore.getState().loadPlays(), useOwnPricesStore.getState().loadPrices()]);
}

const thisDevice = (): string | null =>
  Platform.OS === 'android' ? 'Android phone' : Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : null;

/**
 * The file for "Save a copy". Throws a BackupError when the phone's data can't
 * be read. `damaged` names parts that are damaged and so not in the copy: ask
 * before saving it.
 */
export async function makeCopy(now: number = Date.now()): Promise<{ name: string; text: string; damaged: string[] }> {
  await finishLoading();
  let phone: OnPhone;
  try {
    phone = await readPhone();
  } catch (err) {
    console.warn('[backup] could not read the saved data:', err);
    throw new BackupError("Your data couldn't be read just now, so no copy was saved. Try again.");
  }
  return {
    name: backupFileName(now),
    text: backupText({ savedAt: now, device: thisDevice(), data: phone.data }),
    damaged: phone.damaged,
  };
}

/** The copy in a file someone picked. Throws a BackupError when it can't be used. */
export const readCopy = (text: string): Backup => parseBackup(text, settingDefaults());

/**
 * Android can't read a saved value back past about 2 MB, so a bigger one
 * would be lost for good.
 */
const MAX_ANDROID_VALUE = 1_900_000;

function byteLength(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    // Each half of a surrogate pair counts 2, for the pair's 4 bytes.
    n += c < 0x80 ? 1 : c < 0x800 || (c >= 0xd800 && c <= 0xdfff) ? 2 : 3;
  }
  return n;
}

/** What to write for `merged`, leaving out everything the phone already has as it should be. */
function changes({ data: phone, raw }: OnPhone, merged: BackupData): [string, string][] {
  const pairs: [string, string][] = [];
  const add = (key: string, before: unknown, after: unknown, saved: unknown = after) => {
    if (JSON.stringify(before) !== JSON.stringify(after)) pairs.push([key, JSON.stringify(saved)]);
  };
  add(PLAYS_KEY, phone.plays, merged.plays, { v: 1, games: merged.plays });
  add(OWN_PRICES_KEY, phone.ownPrices, merged.ownPrices, { v: 1, games: merged.ownPrices });
  add(KEYS.gamePrefs, phone.gamePrefs, merged.gamePrefs);
  add(KEYS.blacklist, phone.hiddenIds, merged.hiddenIds);
  add(KEYS.blacklistInfo, phone.hiddenGames, merged.hiddenGames);
  add(KEYS.enabledStates, phone.enabledStates, merged.enabledStates);
  merged.userGames.forEach((user, i) => {
    add(overlayKey('manualAdds', user.username), phone.userGames[i]?.added ?? {}, user.added);
    add(overlayKey('removedIds', user.username), phone.userGames[i]?.removedIds ?? [], user.removedIds);
  });
  add(FRIENDS_KEY, phone.friends, merged.friends, merged.friends.map((username) => ({ username })));
  add(
    KEYS.removedFriendGames,
    phone.removedFriendGames,
    merged.removedFriendGames,
    Object.fromEntries(merged.removedFriendGames.map((r) => [r.username, r.games]))
  );
  add(SETTINGS_KEY, phone.settings, merged.settings);
  add(THEME_STORAGE_KEY, phone.theme, merged.theme, { state: { choice: merged.theme }, version: 1 });
  return pairs;
}

/** Writes `pairs` in one go; if that fails, puts back what was there. */
async function writeAll(pairs: [string, string][], raw: OnPhone['raw']): Promise<void> {
  if (!pairs.length) return;
  try {
    await AsyncStorage.multiSet(pairs);
  } catch (err) {
    console.warn('[backup] could not write the restored data:', err);
    try {
      const before = pairs.map(([key]) => [key, raw.get(key) ?? null] as const);
      const had = before.filter((p): p is readonly [string, string] => p[1] !== null);
      if (had.length) await AsyncStorage.multiSet(had.map(([k, v]) => [k, v]));
      const added = before.filter(([, v]) => v === null).map(([k]) => k);
      if (added.length) await AsyncStorage.multiRemove(added);
    } catch (undoErr) {
      console.warn('[backup] could not put the old data back:', undoErr);
      // Each value is whole, old or merged, so what is there still works.
      throw new BackupError(
        "Only part of the copy was restored, because your phone couldn't save it all. Nothing you had was deleted. Free up some space, then restore the copy again."
      );
    }
    throw new BackupError("The copy couldn't be restored, because your phone couldn't save it. Your data is as it was. Free up some space, then try again.");
  }
}

/** Takes games the copy says were removed out of friends' collections already on this phone. */
async function dropRemovedFriendGames(copy: BackupData): Promise<void> {
  for (const { username, games } of copy.removedFriendGames) {
    await logFailure(`Hiding ${username}'s removed games`, async () => {
      const ids = new Set(games.map((g) => g.bggId));
      const saved = await loadFriendCollection(username);
      const kept = saved?.filter((g) => !ids.has(g.bggId));
      if (saved && kept && kept.length < saved.length) await saveFriendCollection(username, kept, 'keep');
    });
  }
}

/** Reads the stores again from what is saved, then syncs with BGG whatever is missing or old. */
async function reloadStores(): Promise<void> {
  // Anything started during the restore read the old data.
  startNewDataEpoch();
  useCollectionStore.getState().dropSyncs();
  useCollectionStore.setState(useCollectionStore.getInitialState(), true);
  useFriendsStore.setState({ friends: [], removedFriendGames: {} });
  // Their resets drop reads and writes still under way; not loaded yet, so they read again.
  usePlaysStore.getState().resetPlays();
  useOwnPricesStore.getState().reset();
  usePlaysStore.setState({ loaded: false });
  useOwnPricesStore.setState({ loaded: false });
  useSettingsStore.setState({ loaded: false });
  await Promise.all([
    usePlaysStore.getState().loadPlays(),
    useOwnPricesStore.getState().loadPrices(),
    useFriendsStore.getState().loadFriends(),
    useThemeStore.persist.rehydrate(),
    useSettingsStore.getState().loadSettings(),
  ]);
  const { bggUsername, matchAppIcon } = useSettingsStore.getState();
  await useCollectionStore.getState().loadFromCache(bggUsername);
  if (matchAppIcon) void applyAppIcon(themeIcon(useThemeStore.getState().choice));
  // In the background, yours first (joins the sync the root layout starts for a new username).
  void logFailure('Syncing after a restore', async () => {
    await useCollectionStore.getState().syncCollection(bggUsername);
    void useBggPlaysStore.getState().refresh();
    await useFriendsStore.getState().syncAllFriends();
  });
}

/**
 * Adds a copy to what is on this phone (see mergeBackup). Syncs running now
 * are dropped first and nothing is written unless everything could be read.
 * A BGG username already on this phone stays unless `switchUser` is set.
 * Throws a BackupError saying what happened when it fails.
 */
export async function restoreCopy({ data: copy }: Backup, { switchUser = false }: { switchUser?: boolean } = {}): Promise<void> {
  await finishLoading();
  startNewDataEpoch();
  const epoch = dataEpoch();
  try {
    let phone: OnPhone;
    try {
      phone = await readPhone();
    } catch (err) {
      console.warn('[backup] could not read the saved data:', err);
      throw new BackupError("The data on this phone couldn't be read just now, so nothing was changed. Try again.");
    }
    const merged = mergeBackup(phone.data, copy);
    const phoneUser = phone.data.settings.bggUsername;
    if (phoneUser && !switchUser) merged.settings.bggUsername = phoneUser;
    if (Object.keys(merged.plays).length > MAX_PLAYED_GAMES) {
      throw new BackupError(
        `This copy and this phone have more than ${MAX_PLAYED_GAMES.toLocaleString()} played games together, which is more than the app can keep. Nothing was changed.`
      );
    }
    const pairs = changes(phone, merged);
    if (Platform.OS === 'android' && pairs.some(([, value]) => byteLength(value) > MAX_ANDROID_VALUE)) {
      throw new BackupError('This copy and the data on this phone are too much to keep together. Nothing was changed.');
    }
    // "Delete all my data" ran meanwhile.
    if (!isCurrentEpoch(epoch)) throw new BackupError('Nothing was restored. Try again.');
    await writeAll(pairs, phone.raw);
    await dropRemovedFriendGames(copy);
  } finally {
    await logFailure('Loading the restored data', reloadStores);
  }
}
