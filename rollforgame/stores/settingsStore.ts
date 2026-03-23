import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

type SettingsState = {
  bggUsername: string;
  notRecommendedThreshold: number;
  cacheMaxAgeHours: number;
  setBggUsername: (username: string) => void;
  setNotRecommendedThreshold: (value: number) => void;
  setCacheMaxAgeHours: (hours: number) => void;
  loadSettings: () => Promise<void>;
};

const STORAGE_KEY = '@rfg/settings';

export const useSettingsStore = create<SettingsState>((set, get) => ({
  bggUsername: '',
  notRecommendedThreshold: 40,
  cacheMaxAgeHours: 24,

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

  loadSettings: async () => {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      set({
        bggUsername: saved.bggUsername ?? '',
        notRecommendedThreshold: saved.notRecommendedThreshold ?? 40,
        cacheMaxAgeHours: saved.cacheMaxAgeHours ?? 24,
      });
    }
  },
}));

async function persistSettings(state: Partial<SettingsState>) {
  const { bggUsername, notRecommendedThreshold, cacheMaxAgeHours } = state as SettingsState;
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ bggUsername, notRecommendedThreshold, cacheMaxAgeHours })
  );
}
