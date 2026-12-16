import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const KEY = '@rfg/settings';
const saved = async () => JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}');

beforeEach(async () => {
  await AsyncStorage.clear();
  useSettingsStore.setState({ bggUsername: '', notRecommendedThreshold: 40, dealPriceMode: 'withShipping', dealsLocalOnly: true, rollStyle: 'random' });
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
    expect(useSettingsStore.getState()).toMatchObject({ bggUsername: 'dave', dealPriceMode: 'withoutShipping' });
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
    await useSettingsStore.getState().setNotRecommendedThreshold(45);
    expect(await saved()).toMatchObject({ notRecommendedThreshold: 45, dealsLocalOnly: false });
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

describe('settingsStore rollStyle (B4)', () => {
  it('defaults to Pure random and saves a choice with the other settings', async () => {
    expect(useSettingsStore.getState().rollStyle).toBe('random');
    await useSettingsStore.getState().setRollStyle('unplayed');
    await useSettingsStore.getState().setNotRecommendedThreshold(45);
    expect(await saved()).toMatchObject({ rollStyle: 'unplayed', notRecommendedThreshold: 45 });
  });

  it('loads a saved style, and older or unknown values as Pure random', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ rollStyle: 'notRolled' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().rollStyle).toBe('notRolled');
    await AsyncStorage.setItem(KEY, JSON.stringify({ bggUsername: 'dave' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().rollStyle).toBe('random');
    await AsyncStorage.setItem(KEY, JSON.stringify({ rollStyle: 'loaded dice' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().rollStyle).toBe('random');
  });
});
