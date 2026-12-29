/**
 * The iOS project is generated from app.json (scripts/testflight.sh
 * --generate-ios), so what App Store Connect asks for has to be declared there.
 */
import fs from 'fs';
import path from 'path';
import appConfig from '../app.json';

const { stableIds } = require('../plugins/withStablePrivacyIds') as { stableIds: (source: string) => string };

const { ios, plugins } = appConfig.expo;
const MODULES = path.join(__dirname, '..', 'node_modules');

/** Where React Native keeps its own privacy manifests; other packages have one in ios/. */
const REACT_NATIVE = ['React/Resources', 'ReactCommon/cxxreact', ...['boost', 'glog', 'RCT-Folly'].map((d) => `third-party-podspecs/${d}`)];

function packages(): string[] {
  return fs.readdirSync(MODULES).flatMap((name) =>
    name.startsWith('@') ? fs.readdirSync(path.join(MODULES, name)).map((sub) => `${name}/${sub}`) : [name]
  );
}

/** Every "category reason" pair in a PrivacyInfo.xcprivacy file. */
function reasonsIn(file: string): string[] {
  let category = '';
  return [...fs.readFileSync(file, 'utf8').matchAll(/<string>([^<]+)<\/string>/g)].flatMap(([, value]) => {
    if (value.startsWith('NSPrivacyAccessedAPICategory')) category = value;
    return /^[0-9A-F]{4}\.\d$/.test(value) ? [`${category} ${value}`] : [];
  });
}

describe('iOS release settings', () => {
  it('declares every reason the installed libraries give in their privacy manifests', () => {
    const files = [
      ...packages().map((name) => path.join(MODULES, name, 'ios', 'PrivacyInfo.xcprivacy')),
      ...REACT_NATIVE.map((dir) => path.join(MODULES, 'react-native', dir, 'PrivacyInfo.xcprivacy')),
    ].filter((file) => fs.existsSync(file));
    const needed = new Set(files.flatMap(reasonsIn));
    const declared = ios.privacyManifests.NSPrivacyAccessedAPITypes.flatMap((t) =>
      t.NSPrivacyAccessedAPITypeReasons.map((reason) => `${t.NSPrivacyAccessedAPIType} ${reason}`)
    );
    expect(needed.size).toBeGreaterThan(5);
    expect([...needed].filter((reason) => !declared.includes(reason))).toEqual([]);
  });

  it('answers the encryption question and names the app and team', () => {
    expect(ios.config.usesNonExemptEncryption).toBe(false);
    expect(ios.bundleIdentifier).toBe('com.rollforgame.app');
    const script = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'testflight.sh'), 'utf8');
    expect(script).toContain(`<key>teamID</key><string>${ios.appleTeamId}</string>`);
  });

  it('gives the privacy manifest the same ids each time the project is generated', () => {
    const project = (build: string, file: string) =>
      `${build} /* PrivacyInfo.xcprivacy in Resources */ = {fileRef = ${file} /* PrivacyInfo.xcprivacy */; };\n` +
      '13B07F961A680F5B00A75B9A /* RollForGame.app */';
    const first = stableIds(project('7D026202591647FBB8453FAA', '523FE9F1AA0346B6BEF1B422'));
    expect(stableIds(project('245AE0C80F39441F85F924C3', '07834B17E527401F957C4490'))).toBe(first);
    const [build, file, app] = first.match(/[0-9A-F]{24}/g) ?? [];
    expect(build).not.toBe(file);
    expect(app).toBe('13B07F961A680F5B00A75B9A');
    expect(plugins).toContain('./plugins/withStablePrivacyIds');
  });
});
