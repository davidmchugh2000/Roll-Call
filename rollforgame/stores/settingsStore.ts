import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_DEAL_PRICE_MODE, toDealPriceMode, type DealPriceMode } from '@/services/prices';
import { DEFAULT_ROLL_STYLE, toRollStyle, type RollStyle } from '@/services/rollStyle';
import { DEFAULT_WISHLIST_SORT, toWishlistSort, type WishlistSort } from '@/services/wishlistView';
import { isPlainObject, logFailure, readSaved } from '@/services/safeStorage';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';

type SettingsState = {
  bggUsername: string;
  notRecommendedThreshold: number;
  /** Whether deal prices are headlined with or without shipping (see services/prices.ts). */
  dealPriceMode: DealPriceMode;
  /** Deals list only stores in the user's country (see bestDeals in services/prices.ts). */
  dealsLocalOnly: boolean;
  /** Show an estimated total for the user's own collection on the Collection tab (see services/collectionWorth.ts). Off by default. */
  showCollectionWorth: boolean;
  /** Show a gift button on the Collection tab that opens the BGG wishlist, and tag those games in Search (see services/wishlist.ts). Off by default. */
  showWishlist: boolean;
  /** The wishlist's order (see services/wishlistView.ts); its filters aren't kept. */
  wishlistSort: WishlistSort;
  /** The iPhone app icon follows the theme picked in Appearance (see services/appIcon.ts). Off by default. */
  matchAppIcon: boolean;
  /** How the Roll button leans (see services/rollStyle.ts). */
  rollStyle: RollStyle;
  setBggUsername: (username: string) => Promise<void>;
  setNotRecommendedThreshold: (value: number) => Promise<void>;
  setDealPriceMode: (mode: DealPriceMode) => Promise<void>;
  setDealsLocalOnly: (localOnly: boolean) => Promise<void>;
  setShowCollectionWorth: (show: boolean) => Promise<void>;
  setShowWishlist: (show: boolean) => Promise<void>;
  setWishlistSort: (sort: WishlistSort) => Promise<void>;
  setMatchAppIcon: (match: boolean) => Promise<void>;
  setRollStyle: (style: RollStyle) => Promise<void>;
  loadSettings: () => Promise<void>;
};

const STORAGE_KEY = '@rfg/settings';

export const useSettingsStore = create<SettingsState>((set, get) => ({
  bggUsername: '',
  notRecommendedThreshold: 40,
  dealPriceMode: DEFAULT_DEAL_PRICE_MODE,
  dealsLocalOnly: true,
  showCollectionWorth: false,
  showWishlist: false,
  wishlistSort: DEFAULT_WISHLIST_SORT,
  matchAppIcon: false,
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

  setShowCollectionWorth: async (show) => {
    set({ showCollectionWorth: show });
    await persistSettings({ ...get(), showCollectionWorth: show });
  },

  setShowWishlist: async (show) => {
    set({ showWishlist: show });
    await persistSettings({ ...get(), showWishlist: show });
  },

  setWishlistSort: async (sort) => {
    set({ wishlistSort: sort });
    await persistSettings({ ...get(), wishlistSort: sort });
  },

  setMatchAppIcon: async (match) => {
    set({ matchAppIcon: match });
    await persistSettings({ ...get(), matchAppIcon: match });
  },

  setRollStyle: async (style) => {
    set({ rollStyle: style });
    await persistSettings({ ...get(), rollStyle: style });
  },

  loadSettings: async () => {
    const epoch = dataEpoch();
    // Unreadable settings load as defaults; the raw text is kept in @rfg/settings.corrupt.
    const saved = await readSaved<Record<string, unknown>>(STORAGE_KEY, isPlainObject);
    // Deleted while loading: keep the fresh start.
    if (!saved || !isCurrentEpoch(epoch)) return;
    set({
      bggUsername: typeof saved.bggUsername === 'string' ? saved.bggUsername : '',
      notRecommendedThreshold:
        typeof saved.notRecommendedThreshold === 'number' && Number.isFinite(saved.notRecommendedThreshold)
          ? saved.notRecommendedThreshold
          : 40,
      // Settings saved before this existed have no dealPriceMode.
      dealPriceMode: toDealPriceMode(saved.dealPriceMode),
      // Same for dealsLocalOnly: on unless the saved value is exactly false.
      dealsLocalOnly: saved.dealsLocalOnly !== false,
      // Off unless the saved value is exactly true.
      showCollectionWorth: saved.showCollectionWorth === true,
      showWishlist: saved.showWishlist === true,
      wishlistSort: toWishlistSort(saved.wishlistSort),
      matchAppIcon: saved.matchAppIcon === true,
      // Older settings have no roll style: Pure random.
      rollStyle: toRollStyle(saved.rollStyle),
    });
  },
}));

/** Saves the settings; a failed write is logged (the change stays for this run). */
function persistSettings(state: Partial<SettingsState>): Promise<void> {
  const {
    bggUsername,
    notRecommendedThreshold,
    dealPriceMode,
    dealsLocalOnly,
    showCollectionWorth,
    showWishlist,
    wishlistSort,
    matchAppIcon,
    rollStyle,
  } = state as SettingsState;
  return logFailure('Saving settings', () =>
    AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bggUsername,
        notRecommendedThreshold,
        dealPriceMode,
        dealsLocalOnly,
        showCollectionWorth,
        showWishlist,
        wishlistSort,
        matchAppIcon,
        rollStyle,
      })
    )
  );
}
