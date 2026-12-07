import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const KEY = '@rfg/settings';
const saved = async () => JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}');

beforeEach(async () => {
  await AsyncStorage.clear();
  useSettingsStore.setState({ bggUsername: '', notRecommendedThreshold: 40, cacheMaxAgeHours: 24, dealPriceMode: 'withShipping', dealsLocalOnly: true });
});

describe('settingsStore dealPriceMode', () => {
  it('defaults to showing prices with shipping', () => {
    expect(useSettingsStore.getState().dealPriceMode).toBe('withShipping');
  });

  it('saves the choice along with the other settings', async () => {
    await useSettingsStore.getState().setBggUsername('dave');
    await useSettingsStore.getState().setDealPriceMode('withoutShipping');
    expect(useSettingsStore.getState().dealPriceMode).toBe('withoutShipping');
    expect(await saved()).toMatchObject({ bggUsername: 'dave', dealPriceMode: 'withoutShipping' });
  });

  it('keeps the choice when another setting is saved afterwards', async () => {
    await useSettingsStore.getState().setDealPriceMode('withoutShipping');
    await useSettingsStore.getState().setNotRecommendedThreshold(50);
    expect(await saved()).toMatchObject({ notRecommendedThreshold: 50, dealPriceMode: 'withoutShipping' });
  });

  it('loads a saved choice', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ bggUsername: 'dave', dealPriceMode: 'withoutShipping' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState()).toMatchObject({ bggUsername: 'dave', dealPriceMode: 'withoutShipping', cacheMaxAgeHours: 24 });
  });

  it('tolerates settings saved before it existed', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ bggUsername: 'dave', notRecommendedThreshold: 30, cacheMaxAgeHours: 12 }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState()).toMatchObject({ bggUsername: 'dave', notRecommendedThreshold: 30, dealPriceMode: 'withShipping' });
  });

  it('ignores an unknown saved value', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ dealPriceMode: 'cheapest' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().dealPriceMode).toBe('withShipping');
  });
});

describe('settingsStore dealsLocalOnly', () => {
  it('defaults to only stores in the user\'s country', () => {
    expect(useSettingsStore.getState().dealsLocalOnly).toBe(true);
  });

  it('saves the choice along with the other settings', async () => {
    await useSettingsStore.getState().setDealPriceMode('withoutShipping');
    await useSettingsStore.getState().setDealsLocalOnly(false);
    expect(useSettingsStore.getState().dealsLocalOnly).toBe(false);
    expect(await saved()).toMatchObject({ dealPriceMode: 'withoutShipping', dealsLocalOnly: false });
  });

  it('keeps the choice when another setting is saved afterwards', async () => {
    await useSettingsStore.getState().setDealsLocalOnly(false);
    await useSettingsStore.getState().setCacheMaxAgeHours(48);
    expect(await saved()).toMatchObject({ cacheMaxAgeHours: 48, dealsLocalOnly: false });
  });

  it('loads a saved false', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ dealsLocalOnly: false }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().dealsLocalOnly).toBe(false);
  });

  it('tolerates settings saved before it existed (on, other values kept)', async () => {
    useSettingsStore.setState({ dealsLocalOnly: false });
    await AsyncStorage.setItem(KEY, JSON.stringify({ bggUsername: 'dave', dealPriceMode: 'withoutShipping', cacheMaxAgeHours: 12 }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState()).toMatchObject({ bggUsername: 'dave', dealPriceMode: 'withoutShipping', dealsLocalOnly: true });
  });

  it('ignores a value that is not a boolean', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ dealsLocalOnly: 'no' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().dealsLocalOnly).toBe(true);
  });
});
