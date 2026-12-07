import AsyncStorage from '@react-native-async-storage/async-storage';
import { THEME_STORAGE_KEY, useThemeStore } from '@/stores/themeStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const saved = async () => JSON.parse((await AsyncStorage.getItem(THEME_STORAGE_KEY)) ?? 'null');

beforeEach(async () => {
  await AsyncStorage.clear();
  useThemeStore.setState({ choice: 'midnight' });
});

describe('themeStore', () => {
  it('defaults to Midnight', () => {
    expect(useThemeStore.getInitialState().choice).toBe('midnight');
  });

  it('saves the pick to AsyncStorage', async () => {
    useThemeStore.getState().setChoice('tabletop');
    expect(useThemeStore.getState().choice).toBe('tabletop');
    await new Promise((r) => setTimeout(r, 0));
    expect((await saved())?.state).toEqual({ choice: 'tabletop' });
  });

  it('ignores an unknown theme', () => {
    useThemeStore.getState().setChoice('neon' as never);
    expect(useThemeStore.getState().choice).toBe('midnight');
  });

  it('restores a saved pick, and falls back to Midnight for junk', async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ state: { choice: 'system' }, version: 1 }));
    await useThemeStore.persist.rehydrate();
    expect(useThemeStore.getState().choice).toBe('system');

    await AsyncStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ state: { choice: 'neon' }, version: 1 }));
    await useThemeStore.persist.rehydrate();
    expect(useThemeStore.getState().choice).toBe('midnight');
  });
});
