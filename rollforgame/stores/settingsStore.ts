import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_DEAL_PRICE_MODE, toDealPriceMode, type DealPriceMode } from '@/services/prices';

type SettingsState = {
  bggUsername: string;
  notRecommendedThreshold: number;
  cacheMaxAgeHours: number;
  /** Whether deal prices are headlined with or without shipping (see services/prices.ts). */
  dealPriceMode: DealPriceMode;
  /** Deals list only stores in the user's country (see localDeals in services/prices.ts). */
  dealsLocalOnly: boolean;
  setBggUsername: (username: string) => void;
  setNotRecommendedThreshold: (value: number) => void;
  setCacheMaxAgeHours: (hours: number) => void;
  setDealPriceMode: (mode: DealPriceMode) => void;
  setDealsLocalOnly: (localOnly: boolean) => void;
  loadSettings: () => Promise<void>;
};

const STORAGE_KEY = '@rfg/settings';

export const useSettingsStore = create<SettingsState>((set, get) => ({
  bggUsername: '',
  notRecommendedThreshold: 40,
  cacheMaxAgeHours: 24,
  dealPriceMode: DEFAULT_DEAL_PRICE_MODE,
  dealsLocalOnly: true,

  setBggUsername: async (username) => {
    set({ bggUsername: username });
    await persistSettings({ ...get(), bggUsername: username });
  },

  setNotRecommendedThreshold: async (value) => {
    set({ notRecommendedThreshold: value });
    await persistSettings({ ...get(), notRecommendedThreshold: value });
  },

  setCacheMaxAgeHours: async (hours) => {
    set({ cacheMaxAgeHours: hours });
    await persistSettings({ ...get(), cacheMaxAgeHours: hours });
  },

  setDealPriceMode: async (mode) => {
    set({ dealPriceMode: mode });
    await persistSettings({ ...get(), dealPriceMode: mode });
  },

  setDealsLocalOnly: async (localOnly) => {
    set({ dealsLocalOnly: localOnly });
    await persistSettings({ ...get(), dealsLocalOnly: localOnly });
  },

  loadSettings: async () => {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      set({
        bggUsername: saved.bggUsername ?? '',
        notRecommendedThreshold: saved.notRecommendedThreshold ?? 40,
        cacheMaxAgeHours: saved.cacheMaxAgeHours ?? 24,
        // Settings saved before this existed have no dealPriceMode.
        dealPriceMode: toDealPriceMode(saved.dealPriceMode),
        // Same for dealsLocalOnly: on unless the saved value is exactly false.
        dealsLocalOnly: saved.dealsLocalOnly !== false,
      });
    }
  },
}));

async function persistSettings(state: Partial<SettingsState>) {
  const { bggUsername, notRecommendedThreshold, cacheMaxAgeHours, dealPriceMode, dealsLocalOnly } = state as SettingsState;
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ bggUsername, notRecommendedThreshold, cacheMaxAgeHours, dealPriceMode, dealsLocalOnly })
  );
}
