/**
 * scripts/testflight.sh, run in a throwaway repo with stand-ins for Xcode,
 * CocoaPods and npx: nothing is built when a check fails, and ios/ is never lost.
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRIPT = path.join(__dirname, '..', 'scripts', 'testflight.sh');

/** Each stand-in writes its name and arguments to calls.log and fails when FAIL holds its name. */
const STUB = `#!/bin/bash
name="$(basename "$0")"
[ "$name" = npx ] && { shift 2; name="$1"; shift; }
echo "$name $*" >> "$ROOT/calls.log"
case "$name" in
  expo) mkdir -p ios/RollForGame; echo new > ios/RollForGame/Info.plist ;;
  pod) mkdir -p RollForGame.xcworkspace ;;
  xcodebuild) [ -z "\${EDIT_DURING_BUILD:-}" ] || echo "// edit" >> app.ts
    while [ $# -gt 0 ]; do [ "$1" != -archivePath ] || mkdir -p "$2"; shift; done ;;
esac
case " \${FAIL:-} " in *" $name "*) exit 1 ;; esac
exit 0
`;

let root: string;
let app: string;

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|UPLOAD_ONLY|SKIP_UPLOAD)/.test(k)));
  const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  return { ...clean, ...who, GIT_CONFIG_GLOBAL: '/dev/null', HOME: root, ROOT: root, ...extra } as unknown as NodeJS.ProcessEnv;
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: app, env: env(), encoding: 'utf8', stdio: 'pipe' }).trim();

function run(args: string[], extra?: Record<string, string>) {
  fs.rmSync(path.join(root, 'calls.log'), { force: true });
  const r = spawnSync('/bin/bash', [path.join(app, 'scripts/testflight.sh'), ...args], { env: env(extra), encoding: 'utf8' });
  const log = path.join(root, 'calls.log');
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
  return { status: r.status, out: r.stdout + r.stderr, calls, tools: calls.map((c) => c.split(' ')[0]) };
}

function write(file: string, text: string, mode?: number) {
  const full = path.join(app, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text, { mode });
}

function commitAndPush() {
  git('add', '-A');
  git('commit', '-qm', 'change');
  git('push', '-q', 'origin', 'HEAD:main');
}

const BUILD = ['1.1.0', '7'];
const CHECKED = ['tsc', 'jest'];
const BUILT = [...CHECKED, 'PlistBuddy', 'sed', 'xcodebuild', 'xcodebuild'];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'testflight-'));
  app = path.join(root, 'repo', 'rollforgame');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['npx', 'pod', 'xcodebuild', 'PlistBuddy', 'sed']) fs.writeFileSync(path.join(bin, name), STUB, { mode: 0o755 });
  // The real script finds Apple's tools first on the PATH; here the stand-ins have to win, also on a Mac.
  const script = fs
    .readFileSync(SCRIPT, 'utf8')
    .replace(/^export PATH=.*$/m, 'export PATH="$ROOT/bin:$PATH"')
    .replace('/usr/libexec/PlistBuddy', '"$ROOT/bin/PlistBuddy"');
  expect(script).not.toContain('/usr/libexec');
  write('scripts/testflight.sh', script, 0o755);
  write('scripts/check-release.js', 'process.exit(process.env.FAIL === "check-release" ? 1 : 0)');
  write('app.json', '{"expo":{"version":"1.1.0"}}');
  write('app.ts', '');
  write('secrets.ts', 'SECRET-TOKEN');
  write('node_modules/x', '');
  write('../.gitignore', 'ios\nnode_modules\nsecrets.ts\n/ios-copies/\n');
  write('ios/RollCall.xcworkspace/x', '');
  write('ios/RollCall/Info.plist', 'old');
  execFileSync('git', ['init', '-q', '--bare', path.join(root, 'origin.git')], { env: env() });
  execFileSync('git', ['init', '-q', path.join(root, 'repo')], { env: env() });
  git('remote', 'add', 'origin', path.join(root, 'origin.git'));
  commitAndPush();
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('testflight.sh: building', () => {
  it('runs the checks first, builds the ios/ that is there and names the commit', () => {
    const r = run(BUILD);
    expect(r.out).toContain(`commit ${git('rev-parse', 'HEAD')} -> upload`);
    expect(r.status).toBe(0);
    expect(r.tools).toEqual(BUILT);
    expect(r.calls[4]).toContain('ios/RollCall.xcworkspace -scheme RollCall ');
    expect(r.out).not.toContain('SECRET-TOKEN');
  });

  it.each([
    ['check-release', [], /release checks failed/],
    ['tsc', ['tsc'], /type check failed/],
    ['jest', CHECKED, /tests failed/],
  ])('stops before building when %s fails', (name, tools, message) => {
    const r = run(BUILD, { FAIL: name });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(message);
    expect(r.tools).toEqual(tools);
  });

  it('goes past the release checks, and only those, with --beta', () => {
    expect(run(['--beta', ...BUILD], { FAIL: 'check-release' }).tools).toEqual(BUILT);
    expect(run(['--beta', ...BUILD], { FAIL: 'jest' }).status).toBe(1);
  });

  it('refuses uncommitted or unpushed code unless told otherwise', () => {
    write('new.ts', '');
    const dirty = run(BUILD);
    expect(dirty.status).toBe(1);
    expect(dirty.out).toMatch(/new\.ts[^]*not committed/);
    expect(dirty.calls).toEqual([]);
    git('add', '-A');
    git('commit', '-qm', 'local');
    const unpushed = run(BUILD);
    expect(unpushed.status).toBe(1);
    expect(unpushed.out).toMatch(/not pushed/);
    expect(unpushed.calls).toEqual([]);
    expect(run([...BUILD, '--allow-dirty']).tools).toEqual(BUILT);
  });

  it('refuses a version that is not the one in app.json, and unknown options', () => {
    expect(run(['1.2.0', '7']).out).toMatch(/app\.json is 1\.1\.0, not 1\.2\.0/);
    expect(run(['--force', ...BUILD]).out).toMatch(/unknown option/);
  });

  it('uploads an earlier archive only when its commit is known', () => {
    const only = { UPLOAD_ONLY: '1' };
    write('ios/build/RollCall-1.1.0-7.xcarchive/x', '');
    expect(run(BUILD, only)).toMatchObject({ status: 1, calls: [] });
    run(BUILD, { SKIP_UPLOAD: '1' });
    const later = run(BUILD, only);
    expect(later).toMatchObject({ status: 0, tools: ['xcodebuild'] });
    expect(later.out).toContain(git('rev-parse', 'HEAD'));
  });

  it('does not upload when the code changed during the build', () => {
    const r = run(BUILD, { EDIT_DURING_BUILD: '1' });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/changed during the build/);
    expect(r.tools.filter((t) => t === 'xcodebuild')).toHaveLength(1);
    git('checkout', '-q', 'app.ts');
    expect(run(BUILD, { UPLOAD_ONLY: '1' }).status).toBe(1);
  });
});

describe('testflight.sh --generate-ios', () => {
  const copies = () => fs.readdirSync(path.join(root, 'repo', 'ios-copies'));
  const plist = (dir: string) => fs.readFileSync(path.join(dir, 'Info.plist'), 'utf8').trim();

  it('keeps the old folder as a dated copy, and the new project can be built', () => {
    const r = run(['--generate-ios']);
    expect(r.status).toBe(0);
    expect(r.calls).toEqual(['expo prebuild --platform ios --no-install', 'pod install']);
    expect(copies()).toEqual([expect.stringMatching(/^\d{4}-\d\d-\d\d-\d{6}$/)]);
    expect(plist(path.join(root, 'repo', 'ios-copies', copies()[0], 'RollCall'))).toBe('old');
    expect(plist(path.join(app, 'ios', 'RollForGame'))).toBe('new');
    expect(run(BUILD).calls[4]).toContain('-scheme RollForGame ');
  });

  it('puts the old folder back when generating fails', () => {
    const r = run(['--generate-ios'], { FAIL: 'expo' });
    expect(r.status).toBe(1);
    expect(r.calls).toHaveLength(1);
    expect(plist(path.join(app, 'ios', 'RollCall'))).toBe('old');
    expect(copies()).toEqual([expect.stringMatching(/-failed$/)]);
  });

  it('asks for a new project once app.json changed since', () => {
    run(['--generate-ios']);
    write('app.ts', '// other change');
    commitAndPush();
    expect(run(BUILD).status).toBe(0);
    write('app.json', '{"expo":{"version":"1.1.0","name":"x"}}');
    commitAndPush();
    const r = run(BUILD);
    expect(r.out).toMatch(/changed since ios\/ was generated/);
    expect(r.calls).toEqual([]);
  });
});
