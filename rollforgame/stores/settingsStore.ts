import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_DEAL_PRICE_MODE, toDealPriceMode, type DealPriceMode } from '@/services/prices';
import { DEFAULT_ROLL_STYLE, toRollStyle, type RollStyle } from '@/services/rollStyle';

type SettingsState = {
  bggUsername: string;
  notRecommendedThreshold: number;
  /** Whether deal prices are headlined with or without shipping (see services/prices.ts). */
  dealPriceMode: DealPriceMode;
  /** Deals list only stores in the user's country (see bestDeals in services/prices.ts). */
  dealsLocalOnly: boolean;
  /** How the Roll button leans (see services/rollStyle.ts). */
  rollStyle: RollStyle;
  setBggUsername: (username: string) => void;
  setNotRecommendedThreshold: (value: number) => void;
  setDealPriceMode: (mode: DealPriceMode) => void;
  setDealsLocalOnly: (localOnly: boolean) => void;
  setRollStyle: (style: RollStyle) => void;
  loadSettings: () => Promise<void>;
};

const STORAGE_KEY = '@rfg/settings';

export const useSettingsStore = create<SettingsState>((set, get) => ({
  bggUsername: '',
  notRecommendedThreshold: 40,
  dealPriceMode: DEFAULT_DEAL_PRICE_MODE,
  dealsLocalOnly: true,
  rollStyle: DEFAULT_ROLL_STYLE,

  setBggUsername: async (username) => {
    set({ bggUsername: username });
    await persistSettings({ ...get(), bggUsername: username });
  },

  setNotRecommendedThreshold: async (value) => {
    set({ notRecommendedThreshold: value });
    await persistSettings({ ...get(), notRecommendedThreshold: value });
  },

  setDealPriceMode: async (mode) => {
    set({ dealPriceMode: mode });
    await persistSettings({ ...get(), dealPriceMode: mode });
  },

  setDealsLocalOnly: async (localOnly) => {
    set({ dealsLocalOnly: localOnly });
    await persistSettings({ ...get(), dealsLocalOnly: localOnly });
  },

  setRollStyle: async (style) => {
    set({ rollStyle: style });
    await persistSettings({ ...get(), rollStyle: style });
  },

  loadSettings: async () => {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      set({
        bggUsername: saved.bggUsername ?? '',
        notRecommendedThreshold: saved.notRecommendedThreshold ?? 40,
        // Settings saved before this existed have no dealPriceMode.
        dealPriceMode: toDealPriceMode(saved.dealPriceMode),
        // Same for dealsLocalOnly: on unless the saved value is exactly false.
        dealsLocalOnly: saved.dealsLocalOnly !== false,
        // Older settings have no roll style: Pure random.
        rollStyle: toRollStyle(saved.rollStyle),
      });
    }
  },
}));

async function persistSettings(state: Partial<SettingsState>) {
  const { bggUsername, notRecommendedThreshold, dealPriceMode, dealsLocalOnly, rollStyle } = state as SettingsState;
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ bggUsername, notRecommendedThreshold, dealPriceMode, dealsLocalOnly, rollStyle })
  );
}
