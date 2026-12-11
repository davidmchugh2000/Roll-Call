import { APP_SCHEME } from '@/services/share';

/** rollforgame://friend/<username>, opened by app/friend/[name].tsx. */
export const friendDeepLink = (username: string) => `${APP_SCHEME}://friend/${encodeURIComponent(username.trim())}`;

/** What "Share my username" sends: the link, plus the name for anyone whose app doesn't open links. */
export const friendShareMessage = (username: string) =>
  `Add me as a friend on Roll For Game: ${friendDeepLink(username)}\n(My BGG username is ${username.trim()})`;

/**
 * A BGG username as it can come in a link: letters, digits, spaces, "_", "-"
 * and ".", 1 to 50 characters. A guess at BGG's rules, kept loose: a bad
 * name that passes is caught by BGG when the friend is added.
 */
const USERNAME = /^[A-Za-z0-9_.\- ]{1,50}$/;

/** The username from the route param, decoded and trimmed; null when it can't be one. */
export function parseFriendParam(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Already decoded, or a stray "%": check it as it is.
  }
  const name = decoded.trim();
  return USERNAME.test(name) ? name : null;
}

export type FriendLinkStatus =
  | { kind: 'invalid' }
  | { kind: 'self'; name: string }
  | { kind: 'already'; name: string }
  | { kind: 'ask'; name: string };

/** What opening a friend link should do, before asking anything. BGG names are not case-sensitive. */
export function friendLinkStatus(
  raw: string | string[] | undefined,
  ctx: { friends: { username: string }[]; myUsername: string }
): FriendLinkStatus {
  const name = parseFriendParam(raw);
  if (!name) return { kind: 'invalid' };
  const lower = name.toLowerCase();
  if (ctx.myUsername && ctx.myUsername.trim().toLowerCase() === lower) return { kind: 'self', name };
  const existing = ctx.friends.find((f) => f.username.toLowerCase() === lower);
  if (existing) return { kind: 'already', name: existing.username };
  return { kind: 'ask', name };
}
