import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StateStorage } from 'zustand/middleware';
import { dataEpoch, isCurrentEpoch } from './dataEpoch';

/**
 * Reading saved JSON safely. A value that can't be parsed (or has the wrong
 * shape) loads as "nothing saved", so the app starts with defaults, and the
 * raw text is copied once to `<key>.corrupt` before anything can write over
 * it. The first copy is never replaced, so a second bad value can't bury it.
 *
 * The copy is not written when "Delete all my data" ran after the value was
 * read (pass the data epoch taken before the read as `startedEpoch`), so a
 * read that was under way during a delete can't put the old text back.
 */

export const corruptKey = (key: string) => `${key}.corrupt`;

/** Keeps the raw text of an unreadable saved value (first time only) and logs a warning. Never throws. */
export async function keepCorruptCopy(
  key: string,
  raw: string,
  why = 'not valid JSON',
  startedEpoch: number = dataEpoch()
): Promise<void> {
  if (!isCurrentEpoch(startedEpoch)) return;
  console.warn(`[storage] ${key} could not be read (${why}); using defaults. A copy is kept in ${corruptKey(key)}.`);
  try {
    if ((await AsyncStorage.getItem(corruptKey(key))) == null && isCurrentEpoch(startedEpoch)) {
      await AsyncStorage.setItem(corruptKey(key), raw);
    }
  } catch {
    // Nothing more to do: the defaults are already in use.
  }
}

type Check = (value: unknown) => boolean;

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Parses a saved value. null when nothing is saved; when the text isn't JSON
 * or fails `isValid`, a copy is kept (see keepCorruptCopy) and null is returned.
 * `startedEpoch`: the data epoch taken before `raw` was read.
 */
export async function parseSaved<T>(
  key: string,
  raw: string | null | undefined,
  isValid?: Check,
  startedEpoch: number = dataEpoch()
): Promise<T | null> {
  if (raw === null || raw === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    await keepCorruptCopy(key, raw, undefined, startedEpoch);
    return null;
  }
  if (isValid && !isValid(value)) {
    await keepCorruptCopy(key, raw, 'unexpected shape', startedEpoch);
    return null;
  }
  return value as T;
}

/** Reads and parses a saved value (see parseSaved). A failed read also gives null. */
export async function readSaved<T>(key: string, isValid?: Check): Promise<T | null> {
  const epoch = dataEpoch();
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch (err) {
    console.warn(`[storage] ${key} could not be read:`, err);
    return null;
  }
  return parseSaved<T>(key, raw, isValid, epoch);
}

/**
 * AsyncStorage for zustand's persist (createJSONStorage): unreadable JSON
 * reads as nothing saved, with a copy kept, and a failed read as nothing saved,
 * instead of an error. zustand's persist never finishes hydrating after an
 * error, which left the startup gate waiting for good (review H2).
 */
export const safeAsyncStorage: StateStorage = {
  getItem: async (name) => {
    const epoch = dataEpoch();
    let raw: string | null;
    try {
      raw = await AsyncStorage.getItem(name);
    } catch (err) {
      console.warn(`[storage] ${name} could not be read; using defaults:`, err);
      return null;
    }
    if (raw == null) return null;
    try {
      JSON.parse(raw);
      return raw;
    } catch {
      await keepCorruptCopy(name, raw, undefined, epoch);
      return null;
    }
  },
  setItem: (name, value) => AsyncStorage.setItem(name, value),
  removeItem: (name) => AsyncStorage.removeItem(name),
};

/** Runs a store action's saving step, logging instead of rejecting. */
export async function logFailure(what: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (err) {
    console.warn(`[storage] ${what} failed:`, err);
  }
}

type PersistApi = {
  hasHydrated: () => boolean;
  onFinishHydration: (fn: () => void) => () => void;
};

// Stores whose hydration failed. zustand calls onRehydrateStorage's callback
// with the error but never fires onFinishHydration, so whenHydrated listens here too.
const failedHydrations = new Set<string>();
const hydrationFailureListeners = new Set<(name: string) => void>();

/**
 * For persist's onRehydrateStorage: logs a failed hydration (the store keeps
 * its defaults) and lets whenHydrated(…, name) open the startup gate at once.
 */
export function reportHydrationErrors<S>(name: string): (state: S) => (state?: S, error?: unknown) => void {
  return () => (_state, error) => {
    if (!error) {
      failedHydrations.delete(name);
      return;
    }
    console.warn(`[storage] ${name} could not be restored; using defaults:`, error);
    failedHydrations.add(name);
    hydrationFailureListeners.forEach((l) => l(name));
  };
}

/** How long startup waits for a persisted store before going on with defaults. */
export const HYDRATION_TIMEOUT_MS = 3000;

/**
 * Resolves once a persisted store has hydrated, or after `timeoutMs` (the
 * store keeps its defaults). Never rejects and never hangs, so the startup
 * gate always opens even if hydration fails in a way zustand doesn't report.
 */
export function whenHydrated(persistApi: PersistApi, name?: string, timeoutMs = HYDRATION_TIMEOUT_MS): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    let unsub = () => {};
    const onFailure = (failed: string) => {
      if (failed === name) finish();
    };
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsub();
      hydrationFailureListeners.delete(onFailure);
      resolve();
    };
    hydrationFailureListeners.add(onFailure);
    if (name && failedHydrations.has(name)) {
      finish();
      return;
    }
    const timer = setTimeout(() => {
      if (!done) console.warn('[storage] A saved setting took too long to load; using defaults.');
      finish();
    }, timeoutMs);
    unsub = persistApi.onFinishHydration(finish);
    if (persistApi.hasHydrated()) finish();
  });
}

/** Resolves with `work`, or after `timeoutMs` with nothing; never rejects. */
export function settleWithin(work: Promise<unknown>, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    work.then(
      () => { clearTimeout(timer); resolve(); },
      () => { clearTimeout(timer); resolve(); }
    );
  });
}
