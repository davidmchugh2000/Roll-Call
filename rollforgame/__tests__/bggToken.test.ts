import type * as TokenModule from '@/services/bggToken';

const TOKEN = '1f2e3d4c-aaaa-bbbb-cccc-0123456789ab';

function load(secrets: object): typeof TokenModule {
  let mod!: typeof TokenModule;
  jest.isolateModules(() => {
    jest.doMock('@/secrets', () => secrets, { virtual: true });
    mod = require('@/services/bggToken');
  });
  return mod;
}

const { encodeToken, decodeToken } = load({});
const tokenWith = (secrets: object) => load(secrets).getBggToken();

describe('token obfuscation', () => {
  it('round-trips', () => {
    expect(decodeToken(encodeToken(TOKEN))).toBe(TOKEN);
  });

  it('does not contain the plain token', () => {
    const { data } = encodeToken(TOKEN);
    expect(String.fromCharCode(...data)).not.toContain(TOKEN);
    expect(data.join(',')).not.toBe(Array.from(TOKEN, (c) => c.charCodeAt(0)).join(','));
  });

  it('uses a different key each time', () => {
    expect(encodeToken(TOKEN).key).not.toEqual(encodeToken(TOKEN).key);
  });
});

describe('getBggToken', () => {
  it('decodes the obfuscated form from secrets.ts', () => {
    expect(tokenWith({ BGG_TOKEN_OBFUSCATED: encodeToken(TOKEN) })).toBe(TOKEN);
  });

  it('still accepts an old plain-text secrets.ts', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(tokenWith({ BGG_API_TOKEN: 'plain' })).toBe('plain');
    warn.mockRestore();
  });

  it('returns an empty string when no token is configured', () => {
    expect(tokenWith({})).toBe('');
  });
});
