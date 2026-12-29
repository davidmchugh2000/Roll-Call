import * as bggApi from '@/services/bggApi';
import { normalizeUsername } from '@/services/cache';

// Usernames BGG has said don't exist, since the app opened. A sync that only
// failed (offline, BGG down) says nothing about the name, so it isn't kept here.
const unknown = new Set<string>();

export function isKnownMissing(username: string): boolean {
  return unknown.has(normalizeUsername(username));
}

/** Fetches the user's own collection, remembering a name BGG says doesn't exist. */
export async function fetchCollection(...args: Parameters<typeof bggApi.fetchCollection>) {
  const name = normalizeUsername(args[0]);
  try {
    const items = await bggApi.fetchCollection(...args);
    unknown.delete(name);
    return items;
  } catch (err) {
    if (err instanceof Error && /invalid username/i.test(err.message)) unknown.add(name);
    throw err;
  }
}
