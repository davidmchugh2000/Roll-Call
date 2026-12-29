import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { BGG_PLAYS_KEY, bggPlaysText, parseBggPlays, readBggPlays, type BggPlays } from '@/services/bggPlays';
import { normalizeUsername } from '@/services/cache';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';
import { useSettingsStore } from '@/stores/settingsStore';

const DAY_MS = 86400000;
/** How often everything is read again, for changes on BGG to plays older than REREAD_DAYS. */
const FULL_READ_MS = 30 * DAY_MS;
/** After a failure, how long until it is tried again by itself. */
const RETRY_MS = 3600000;

type BggPlaysState = {
  /** What is saved, whoever it is for: check `user` before using it. */
  saved: BggPlays | null;
  loaded: boolean;
  load: () => Promise<void>;
  /**
   * Reads new plays from BGG when a day has passed, or now with `force`. Does
   * nothing without a username or with the setting off. Never rejects: when
   * BGG doesn't answer, what was saved stays in use.
   */
  refresh: (force?: boolean) => Promise<void>;
};

let running: { user: string; epoch: number; promise: Promise<void> } | null = null;
let failed: { user: string; at: number } | null = null;

/** The username to read plays for, or '' when there is none or it is turned off. */
const wantedUser = () => {
  const { bggUsername, useBggPlays } = useSettingsStore.getState();
  return useBggPlays ? normalizeUsername(bggUsername) : '';
};

export const useBggPlaysStore = create<BggPlaysState>((set, get) => ({
  saved: null,
  loaded: false,

  load: async () => {
    if (get().loaded) return;
    const epoch = dataEpoch();
    const raw = await AsyncStorage.getItem(BGG_PLAYS_KEY).catch(() => null);
    if (isCurrentEpoch(epoch) && !get().loaded) set({ saved: parseBggPlays(raw), loaded: true });
  },

  refresh: (force = false) => {
    const user = wantedUser();
    if (!user) return Promise.resolve();
    if (running?.user === user && isCurrentEpoch(running.epoch)) return running.promise;
    const epoch = dataEpoch();
    // Everything deleted, another username or the setting turned off meanwhile.
    const dropped = () => !isCurrentEpoch(epoch) || wantedUser() !== user;
    const run = async () => {
      await get().load();
      const now = Date.now();
      const { saved } = get();
      const mine = saved?.user === user ? saved : null;
      const since = (then: number | undefined) => (then === undefined || then > now ? Infinity : now - then);
      if (dropped() || (!force && since(mine?.readAt) < DAY_MS)) return;
      if (!force && failed?.user === user && since(failed.at) < RETRY_MS) return;
      const all = since(mine?.fullAt) >= (force ? DAY_MS : FULL_READ_MS);
      try {
        const plays = await readBggPlays(user, all ? null : mine, now, dropped);
        if (dropped()) return;
        // BGG can answer with nothing while it has problems.
        if (all && !force && mine && !Object.keys(plays.games).length && Object.keys(mine.games).length) {
          throw new Error('BGG sent no plays; keeping the saved ones');
        }
        failed = null;
        set({ saved: plays });
        await AsyncStorage.setItem(BGG_PLAYS_KEY, bggPlaysText(plays));
      } catch (err) {
        if (dropped()) return;
        failed = { user, at: now };
        console.warn('[plays] could not update the BGG plays:', err instanceof Error ? err.message : err);
      }
    };
    const entry = { user, epoch, promise: run() };
    running = entry;
    return entry.promise.finally(() => {
      if (running === entry) running = null;
    });
  },
}));

/** Forgets what failed and what is running (tests, and "Delete all my data"). */
export function resetBggPlays(): void {
  running = null;
  failed = null;
  useBggPlaysStore.setState({ saved: null, loaded: true });
}
