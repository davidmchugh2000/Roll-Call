const withAlternateAppIcons = require('expo-alternate-app-icons/app.plugin');

/** One icon per theme except Midnight, whose icon is the app's regular one. services/appIcon.ts uses the same names. */
const THEME_ICONS = ['Daylight', 'Tabletop', 'Pop', 'Dungeon'];

/**
 * Adds the theme icons to the iOS project. The same image is given for light
 * and dark so iOS doesn't recolor a theme's icon in dark mode.
 *
 * iPhone only: on Android the package replaces the app's launcher entry with
 * one per icon, so its Android changes are dropped.
 */
module.exports = function withThemeIcons(config) {
  const android = { ...config.mods?.android };
  const plugin = withAlternateAppIcons.default ?? withAlternateAppIcons;
  const result = plugin(
    config,
    THEME_ICONS.map((name) => {
      const image = `./assets/theme-icons/${name}.png`;
      return { name, ios: { light: image, dark: image, tinted: image } };
    })
  );
  result.mods = { ...result.mods, android };
  return result;
};
module.exports.THEME_ICONS = THEME_ICONS;
