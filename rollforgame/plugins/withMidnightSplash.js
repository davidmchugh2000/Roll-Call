const fs = require('fs');
const path = require('path');
const { withAppDelegate, withFinalizedMod } = require('expo/config-plugins');

/**
 * iOS keeps showing the splash it saved from the previous version when the
 * image and color names stay the same, so they are renamed. Change these names
 * again whenever the splash changes.
 */
const RENAMES = {
  'SplashScreenLegacy.imageset': 'SplashLogoMidnight.imageset',
  'SplashScreenBackground.colorset': 'SplashColorMidnight.colorset',
};
const COLOR = 'SplashColorMidnight';

/** Gives React Native's root view the splash color, so no white shows between the splash and the first screen. */
function addRootColor(source) {
  if (source.includes(COLOR)) return source;
  const start = /factory\.startReactNative\([^)]*\)\n/;
  if (!start.test(source)) throw new Error('withMidnightSplash: startReactNative not found in AppDelegate.swift');
  return source.replace(
    start,
    (call) => `${call}    window?.rootViewController?.view.backgroundColor = UIColor(named: "${COLOR}")\n`
  );
}

function renameInStoryboard(source) {
  return source
    .replace(/image(\s+name)?="SplashScreenLegacy"/g, 'image$1="SplashLogoMidnight"')
    .replace(/name="SplashScreenBackground"/g, `name="${COLOR}"`);
}

module.exports = function withMidnightSplash(config) {
  config = withAppDelegate(config, (mod) => {
    mod.modResults.contents = addRootColor(mod.modResults.contents);
    return mod;
  });
  return withFinalizedMod(config, [
    'ios',
    (mod) => {
      const app = path.join(mod.modRequest.platformProjectRoot, mod.modRequest.projectName);
      for (const [from, to] of Object.entries(RENAMES)) {
        const source = path.join(app, 'Images.xcassets', from);
        fs.cpSync(source, path.join(app, 'Images.xcassets', to), { recursive: true });
        fs.rmSync(source, { recursive: true });
      }
      const storyboard = path.join(app, 'SplashScreen.storyboard');
      fs.writeFileSync(storyboard, renameInStoryboard(fs.readFileSync(storyboard, 'utf8')));
      return mod;
    },
  ]);
};
