import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { reportHydrationErrors, safeAsyncStorage } from '@/services/safeStorage';
import { DEFAULT_THEME_CHOICE, isThemeChoice, type ThemeChoice } from '@/theme/themes';

type ThemeState = {
  /** The player's pick: a theme id, or 'system' to follow the phone. */
  choice: ThemeChoice;
  setChoice: (choice: ThemeChoice) => void;
};

export const THEME_STORAGE_KEY = '@rfg/theme';

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      choice: DEFAULT_THEME_CHOICE,
      setChoice: (choice) => {
        if (isThemeChoice(choice)) set({ choice });
      },
    }),
    {
      name: THEME_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => safeAsyncStorage),
      onRehydrateStorage: reportHydrationErrors<ThemeState>(THEME_STORAGE_KEY),
      partialize: (s) => ({ choice: s.choice }),
      // A stored value from a removed theme (or junk) falls back to the default.
      merge: (persisted, current) => {
        const choice = (persisted as Partial<ThemeState> | undefined)?.choice;
        return { ...current, choice: isThemeChoice(choice) ? choice : DEFAULT_THEME_CHOICE };
      },
    }
  )
);
