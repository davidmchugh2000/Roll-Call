const { withGradleProperties } = require('expo/config-plugins');

/** The setting AsyncStorage's Android build reads; it allows 6 MB without it. */
const KEY = 'AsyncStorage_db_size_in_MB';
const SIZE_MB = 50;

/**
 * Android only: raises the most the app may save on the phone. A collection
 * is written next to the old copy before that is removed, so at 6 MB a
 * collection of a few thousand games could not be saved. It is a ceiling, not
 * space that is set aside.
 */
module.exports = function withAndroidStorageLimit(config) {
  return withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter((item) => !(item.type === 'property' && item.key === KEY));
    mod.modResults.push({ type: 'property', key: KEY, value: String(SIZE_MB) });
    return mod;
  });
};
