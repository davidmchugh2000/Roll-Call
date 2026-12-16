/**
 * Review A (data layer) — PR #4: friend storage races and BGG token handling.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as api from '@/services/bggApi';
import { useFriendsStore } from '@/stores/friendsStore';
import { isFriendCollectionStale, loadFriendCollection } from '@/services/cache';
import { decodeToken } from '@/services/bggToken';
import { colItem, thingItem } from '../helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/bggApi', () => ({
  ...jest.requireActual('@/services/bggApi'),
  fetchCollection: jest.fn(),
  fetchExpansions: jest.fn(),
  fetchThingDetails: jest.fn(),
}));

const mocked = api as jest.Mocked<typeof api>;
const realApi = jest.requireActual('@/services/bggApi') as typeof api;
const initial = useFriendsStore.getState();
const fs_ = () => useFriendsStore.getState();

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  useFriendsStore.setState(initial, true);
  mocked.fetchExpansions.mockResolvedValue([]);
  mocked.fetchThingDetails.mockImplementation(async (ids: string[]) => ids.map((i) => thingItem(i)));
});

describe('A7 friends', () => {
  it('removing a friend while their sync is running leaves their games in storage', async () => {
    const bgg = deferred<ReturnType<typeof colItem>[]>();
    mocked.fetchCollection.mockReturnValue(bgg.promise);
    const add = fs_().addFriend('bob');
    await Promise.resolve();
    await fs_().removeFriend('bob');
    bgg.resolve([colItem('1')]);
    await add;
    expect(fs_().friends).toEqual([]);
    expect(await loadFriendCollection('bob')).toBeNull();
  });

  it('toggling one friend game marks a half-downloaded friend collection as fresh for 24h', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    mocked.fetchThingDetails.mockResolvedValue([thingItem('1')]); // batch for '2' failed
    await fs_().addFriend('bob');
    expect(await isFriendCollectionStale('bob')).toBe(true);
    await fs_().toggleFriendGame('bob', '1');
    expect(await isFriendCollectionStale('bob')).toBe(true);
  });

  it('a toggle made while the friend sync is downloading /thing details is lost', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    await fs_().addFriend('bob');
    const things = deferred<ReturnType<typeof thingItem>[]>();
    mocked.fetchThingDetails.mockReturnValue(things.promise);
    const sync = fs_().syncFriend('bob', true);
    await new Promise((r) => setTimeout(r, 0));
    await fs_().toggleFriendGame('bob', '1');
    things.resolve([thingItem('1')]);
    await sync;
    expect(fs_().friends[0].games[0].enabled).toBe(false);
  });

  it('base request empty while expansions succeed: friend base games are dropped', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1'), colItem('2')]);
    await fs_().addFriend('bob');
    mocked.fetchCollection.mockResolvedValue([]);
    mocked.fetchExpansions.mockResolvedValue([colItem('e1', { subtype: 'boardgameexpansion' })]);
    // Adapted (stale): H1 was fixed by refusing the whole partial answer
    // (the sync fails and the saved games stay), not by merging the
    // expansions in; E-friendPoll checks the same. The base games survive.
    await fs_().syncFriend('bob', true).catch(() => undefined);
    expect((await loadFriendCollection('bob'))!.map((g) => g.bggId).sort()).toEqual(['1', '2']);
  });

  it('adding the same friend with different case is ignored', async () => {
    mocked.fetchCollection.mockResolvedValue([colItem('1')]);
    await fs_().addFriend('bob');
    await fs_().addFriend('BOB');
    expect(fs_().friends.map((f) => f.username)).toEqual(['bob']);
  });
});

describe('A8 BGG token', () => {
  const TOKEN = 'test-token'; // from __tests__/helpers/secrets.stub.ts

  it('Authorization header is sent only to boardgamegeek.com/xmlapi2 and the token is never logged', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const logs: unknown[][] = [];
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a))
    );
    const responses = [
      { status: 401, body: 'Unauthorized' },
      { status: 200, body: '<errors><error><message>Invalid username specified</message></error></errors>' },
      { status: 200, body: '<items totalitems="0"></items>' },
    ];
    (global as any).fetch = jest.fn(async (url: string, init: any) => {
      calls.push({ url, headers: init?.headers ?? {} });
      const r = responses.shift() ?? { status: 404, body: '' };
      return { status: r.status, text: async () => r.body };
    });
    await expect(realApi.fetchCollection('x')).rejects.toThrow(/authentication/);
    await expect(realApi.fetchCollection('x')).rejects.toThrow(/Invalid username/);
    await expect(realApi.fetchThingDetails(['1'])).resolves.toEqual([]);
    await realApi.fetchThingDetails(['2']); // 404 -> swallowed + console.warn
    spies.forEach((s) => s.mockRestore());

    for (const c of calls) {
      expect(new URL(c.url).host).toBe('boardgamegeek.com');
      expect(c.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    }
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
  });

  it('encode script: output decodes back to the token and stdout never contains it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enc-'));
    fs.mkdirSync(path.join(dir, 'scripts'));
    fs.copyFileSync(path.join(__dirname, '../../scripts/encode-bgg-token.js'), path.join(dir, 'scripts/x.js'));
    const token = 'abcd1234-ef56-7890-abcd-1234567890ef';
    const out = execFileSync('node', [path.join(dir, 'scripts/x.js')], {
      env: { ...process.env, BGG_API_TOKEN: token },
      encoding: 'utf8',
    });
    expect(out).not.toContain(token);
    const src = fs.readFileSync(path.join(dir, 'secrets.ts'), 'utf8');
    expect(src).not.toContain(token);
    const nums = (name: string) => JSON.parse(new RegExp(`${name}: (\\[[^\\]]*\\])`).exec(src)![1]) as number[];
    expect(decodeToken({ data: nums('data'), key: nums('key') })).toBe(token);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // Adapted with the M6 fix: the documented command is now `npm run
  // encode-token` with the token typed at a hidden prompt or piped in, since
  // npm prints any argument in its banner and nothing in the script can stop
  // that. This runs the documented command, then checks an argument is refused.
  it('encode script via the documented `npm run encode-token` (token on stdin) never echoes the token', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enc-'));
    fs.mkdirSync(path.join(dir, 'scripts'));
    fs.copyFileSync(path.join(__dirname, '../../scripts/encode-bgg-token.js'), path.join(dir, 'scripts/encode-bgg-token.js'));
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'x', version: '1.0.0', scripts: { 'encode-token': 'node scripts/encode-bgg-token.js' } })
    );
    const token = 'abcd1234-ef56-7890-abcd-1234567890ef';
    const env = { ...process.env };
    delete env.BGG_API_TOKEN;
    const out = execFileSync('npm', ['run', 'encode-token'], { cwd: dir, encoding: 'utf8', input: `${token}\n`, env });
    expect(out).not.toContain(token);
    const src = fs.readFileSync(path.join(dir, 'secrets.ts'), 'utf8');
    expect(src).not.toContain(token);
    const nums = (name: string) => JSON.parse(new RegExp(`${name}: (\\[[^\\]]*\\])`).exec(src)![1]) as number[];
    expect(decodeToken({ data: nums('data'), key: nums('key') })).toBe(token);

    // The old form is refused: nothing is written, and the script says why.
    fs.rmSync(path.join(dir, 'secrets.ts'));
    let refused: { status?: number; stderr?: string } = {};
    try {
      execFileSync('node', [path.join(dir, 'scripts/encode-bgg-token.js'), token], { cwd: dir, encoding: 'utf8', stdio: 'pipe', env });
    } catch (err) {
      refused = err as { status?: number; stderr?: string };
    }
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(/argument/);
    expect(refused.stderr).not.toContain(token);
    expect(fs.existsSync(path.join(dir, 'secrets.ts'))).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a BGG error that echoes the token never carries it into a message', () => {
    const { BGGError, checkBGGResponse } = realApi;
    expect(new BGGError(`failed for Bearer ${TOKEN}`).message).not.toContain(TOKEN);
    let message = '';
    try {
      checkBGGResponse({ status: 200, body: `<errors><error><message>bad token ${TOKEN}</message></error></errors>` });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('bad token');
    expect(message).not.toContain(TOKEN);
  });
});
