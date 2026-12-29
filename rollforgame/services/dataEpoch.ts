/**
 * The "data epoch": bumped by "Delete all my data" (and by restoring a copy,
 * which also changes everything saved). Work that started
 * before a delete (a BGG sync, a cache load, a device-cache fetch) notes the
 * epoch when it starts and checks it before it writes to storage or puts
 * data on screen; if a delete happened in between, it drops its result.
 * Without this a sync running during a delete would write the deleted
 * collection back when it finished.
 */
let epoch = 0;

/** The current epoch; keep it at the start of async work. */
export function dataEpoch(): number {
  return epoch;
}

/** True when no delete has happened since `started` was taken. */
export function isCurrentEpoch(started: number): boolean {
  return started === epoch;
}

/** Called by deleteAllMyData and restoreCopy: everything already running becomes stale. */
export function startNewDataEpoch(): void {
  epoch++;
  for (const l of [...listeners]) l();
}

const listeners = new Set<() => void>();

/** Calls `listener` whenever a new epoch starts (a delete); returns the unsubscribe. */
export function subscribeDataEpoch(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
