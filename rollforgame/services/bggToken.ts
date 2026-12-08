/**
 * BGG API token access.
 *
 * Roll For Game has no server (by design: $0 upkeep), so the token has to
 * ship inside the app. That can never be fully secret: anyone determined can
 * recover it from the bundle or by watching network traffic. What this does
 * is keep it out of plain sight, so `strings` on the IPA/APK or a grep of the
 * JS bundle does not find it. secrets.ts holds the token XOR-ed with a random
 * key (generate it with `npm run encode-token`, which asks for the token), and it is only
 * decoded in memory when a request is made.
 *
 * If the token leaks anyway, rotate it at boardgamegeek.com/applications and
 * ship a build with the new one.
 */
import * as secrets from '@/secrets';

export type EncodedToken = { data: number[]; key: number[] };

function randomBytes(n: number): number[] {
  return Array.from({ length: n }, () => Math.floor(Math.random() * 256));
}

// Char codes rather than TextEncoder/TextDecoder, which older Hermes builds
// lack. BGG tokens are ASCII (UUID-like), which the encode script checks.
function codes(text: string): number[] {
  return Array.from(text, (c) => c.charCodeAt(0) & 0xff);
}

export function encodeToken(token: string, key: number[] = randomBytes(token.length)): EncodedToken {
  const bytes = codes(token);
  if (key.length < bytes.length) throw new Error('key shorter than token');
  return { data: bytes.map((b, i) => b ^ key[i]), key: key.slice(0, bytes.length) };
}

export function decodeToken({ data, key }: EncodedToken): string {
  return String.fromCharCode(...data.map((b, i) => b ^ key[i]));
}

let cached: string | null = null;
let warned = false;

export function getBggToken(): string {
  if (cached !== null) return cached;
  const s = secrets as Record<string, unknown>;
  const encoded = s.BGG_TOKEN_OBFUSCATED as EncodedToken | undefined;
  if (encoded?.data && encoded?.key) {
    cached = decodeToken(encoded);
  } else if (typeof s.BGG_API_TOKEN === 'string') {
    // Old plain-text secrets.ts still works, but the token is then readable
    // in the bundle.
    if (__DEV__ && !warned) {
      warned = true;
      console.warn('[BGG] secrets.ts has a plain-text token. Run `npm run encode-token` to obfuscate it.');
    }
    cached = s.BGG_API_TOKEN;
  } else {
    cached = '';
  }
  return cached;
}

/** Test hook. */
export function _resetBggTokenCache(): void {
  cached = null;
  warned = false;
}
