import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setCredentials, loginBGG } from '@/services/bggApi';

type SettingsState = {
  bggUsername: string;
  bggPassword: string;
  notRecommendedThreshold: number;
  cacheMaxAgeHours: number;
  setBggUsername: (username: string) => void;
  setBggPassword: (password: string) => Promise<void>;
  setNotRecommendedThreshold: (value: number) => void;
  setCacheMaxAgeHours: (hours: number) => void;
  loadSettings: () => Promise<void>;
};

const STORAGE_KEY = '@rfg/settings';

export const useSettingsStore = create<SettingsState>((set, get) => ({
  bggUsername: '',
  bggPassword: '',
  notRecommendedThreshold: 40,
  cacheMaxAgeHours: 24,

  setBggUsername: async (username) => {
    set({ bggUsername: username });
    setCredentials(username, get().bggPassword);
    await persistSettings({ ...get(), bggUsername: username });
  },

  setBggPassword: async (password) => {
    set({ bggPassword: password });
    const username = get().bggUsername;
    if (username && password) await loginBGG(username, password);
    await persistSettings({ ...get(), bggPassword: password });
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
      const username = saved.bggUsername ?? '';
      const password = saved.bggPassword ?? '';
      set({
        bggUsername: username,
        bggPassword: password,
        notRecommendedThreshold: saved.notRecommendedThreshold ?? 40,
        cacheMaxAgeHours: saved.cacheMaxAgeHours ?? 24,
      });
      if (username && password) loginBGG(username, password).catch(() => {});
    }
  },
}));

async function persistSettings(state: Partial<SettingsState>) {
  const { bggUsername, bggPassword, notRecommendedThreshold, cacheMaxAgeHours } = state as SettingsState;
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ bggUsername, bggPassword, notRecommendedThreshold, cacheMaxAgeHours })
  );
}
