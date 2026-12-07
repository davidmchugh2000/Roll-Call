import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StateStorage } from 'zustand/middleware';

/**
 * Reading saved JSON safely. A value that can't be parsed (or has the wrong
 * shape) loads as "nothing saved", so the app starts with defaults, and the
 * raw text is copied once to `<key>.corrupt` before anything can write over
 * it. The first copy is never replaced, so a second bad value can't bury it.
 */

export const corruptKey = (key: string) => `${key}.corrupt`;

/** Keeps the raw text of an unreadable saved value (first time only) and logs a warning. Never throws. */
export async function keepCorruptCopy(key: string, raw: string, why = 'not valid JSON'): Promise<void> {
  console.warn(`[storage] ${key} could not be read (${why}); using defaults. A copy is kept in ${corruptKey(key)}.`);
  try {
    if ((await AsyncStorage.getItem(corruptKey(key))) == null) {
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
 */
export async function parseSaved<T>(key: string, raw: string | null | undefined, isValid?: Check): Promise<T | null> {
  if (raw === null || raw === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    await keepCorruptCopy(key, raw);
    return null;
  }
  if (isValid && !isValid(value)) {
    await keepCorruptCopy(key, raw, 'unexpected shape');
    return null;
  }
  return value as T;
}

/** Reads and parses a saved value (see parseSaved). A failed read also gives null. */
export async function readSaved<T>(key: string, isValid?: Check): Promise<T | null> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch (err) {
    console.warn(`[storage] ${key} could not be read:`, err);
    return null;
  }
  return parseSaved<T>(key, raw, isValid);
}

/**
 * AsyncStorage for zustand's persist (createJSONStorage): unreadable JSON
 * reads as nothing saved, with a copy kept, instead of an error.
 */
export const safeAsyncStorage: StateStorage = {
  getItem: async (name) => {
    const raw = await AsyncStorage.getItem(name);
    if (raw == null) return null;
    try {
      JSON.parse(raw);
      return raw;
    } catch {
      await keepCorruptCopy(name, raw);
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
