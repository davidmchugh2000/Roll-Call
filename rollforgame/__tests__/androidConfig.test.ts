import appConfig from '../app.json';

const withAndroidStorageLimit = require('../plugins/withAndroidStorageLimit') as (config: object) => {
  mods: { android: { gradleProperties: (config: object) => Promise<{ modResults: object[] }> } };
};

describe('Android build settings', () => {
  it('raises the storage limit once, whatever was there before', async () => {
    expect(appConfig.expo.plugins).toContain('./plugins/withAndroidStorageLimit');
    const config = withAndroidStorageLimit({ name: 'x', slug: 'x' });
    const other = { type: 'property', key: 'hermesEnabled', value: 'true' };
    const { modResults } = await config.mods.android.gradleProperties({
      ...config,
      modRequest: {},
      modResults: [other, { type: 'property', key: 'AsyncStorage_db_size_in_MB', value: '6' }],
    });
    expect(modResults).toEqual([other, { type: 'property', key: 'AsyncStorage_db_size_in_MB', value: '50' }]);
  });

  it('asks for no storage or draw-over-apps permission', () => {
    expect(appConfig.expo.android.blockedPermissions).toEqual([
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
    ]);
  });

  it('starts on the splash color, not white', () => {
    expect(appConfig.expo.android.backgroundColor).toBe(appConfig.expo.android.splash.backgroundColor);
  });
});
