import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_DEAL_PRICE_MODE, toDealPriceMode, type DealPriceMode } from '@/services/prices';
import { DEFAULT_ROLL_STYLE, toRollStyle, type RollStyle } from '@/services/rollStyle';
import { DEFAULT_WISHLIST_SORT, toWishlistSort, type WishlistSort } from '@/services/wishlistView';
import { isPlainObject, logFailure, parseSaved } from '@/services/safeStorage';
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
  /** Count the plays logged on BGG along with the phone's (see services/bggPlays.ts). On by default. */
  useBggPlays: boolean;
  /** The wishlist's order (see services/wishlistView.ts); its filters aren't kept. */
  wishlistSort: WishlistSort;
  /** The iPhone app icon follows the theme picked in Appearance (see services/appIcon.ts). Off by default. */
  matchAppIcon: boolean;
  /** How the Roll button leans (see services/rollStyle.ts). */
  rollStyle: RollStyle;
  /** True once the saved settings were read; until then nothing is written over them. */
  loaded: boolean;
  /** Settings changed before that, kept on top of the saved ones once they are read. */
  unsaved: Partial<SavedSettings>;
  setBggUsername: (username: string) => Promise<void>;
  setNotRecommendedThreshold: (value: number) => Promise<void>;
  setDealPriceMode: (mode: DealPriceMode) => Promise<void>;
  setDealsLocalOnly: (localOnly: boolean) => Promise<void>;
  setShowCollectionWorth: (show: boolean) => Promise<void>;
  setShowWishlist: (show: boolean) => Promise<void>;
  setUseBggPlays: (use: boolean) => Promise<void>;
  setWishlistSort: (sort: WishlistSort) => Promise<void>;
  setMatchAppIcon: (match: boolean) => Promise<void>;
  setRollStyle: (style: RollStyle) => Promise<void>;
  loadSettings: () => Promise<void>;
};

type SavedSettings = Pick<
  SettingsState,
  | 'bggUsername'
  | 'notRecommendedThreshold'
  | 'dealPriceMode'
  | 'dealsLocalOnly'
  | 'showCollectionWorth'
  | 'showWishlist'
  | 'useBggPlays'
  | 'wishlistSort'
  | 'matchAppIcon'
  | 'rollStyle'
>;

export const STORAGE_KEY = '@rfg/settings';

// The read in flight, shared by startup and changes made before it lands.
let loading: Promise<void> | null = null;

export const useSettingsStore = create<SettingsState>(() => ({
  bggUsername: '',
  notRecommendedThreshold: 40,
  dealPriceMode: DEFAULT_DEAL_PRICE_MODE,
  dealsLocalOnly: true,
  showCollectionWorth: false,
  showWishlist: false,
  useBggPlays: true,
  wishlistSort: DEFAULT_WISHLIST_SORT,
  matchAppIcon: false,
  rollStyle: DEFAULT_ROLL_STYLE,
  loaded: false,
  unsaved: {},

  setBggUsername: (username) => change({ bggUsername: username }),
  setNotRecommendedThreshold: (value) => change({ notRecommendedThreshold: value }),
  setDealPriceMode: (mode) => change({ dealPriceMode: mode }),
  setDealsLocalOnly: (localOnly) => change({ dealsLocalOnly: localOnly }),
  setShowCollectionWorth: (show) => change({ showCollectionWorth: show }),
  setShowWishlist: (show) => change({ showWishlist: show }),
  setUseBggPlays: (use) => change({ useBggPlays: use }),
  setWishlistSort: (sort) => change({ wishlistSort: sort }),
  setMatchAppIcon: (match) => change({ matchAppIcon: match }),
  setRollStyle: (style) => change({ rollStyle: style }),

  loadSettings: () => {
    // One read at a time; a change made meanwhile waits for it (see change).
    loading ??= readSettings();
    const run = loading;
    void run.finally(() => {
      if (loading === run) loading = null;
    });
    return run;
  },
}));

/** Reads the saved settings into the store. If the read fails, `loaded` stays false. */
async function readSettings(): Promise<void> {
  const { setState: set, getState: get } = useSettingsStore;
  const epoch = dataEpoch();
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(STORAGE_KEY);
  } catch (err) {
    // Not "nothing saved": defaults for now, and nothing is written over the
    // saved settings until they can be read.
    console.warn(`[storage] ${STORAGE_KEY} could not be read; using defaults:`, err);
    return;
  }
  // Unreadable settings load as defaults; the raw text is kept in @rfg/settings.corrupt.
  const saved = await parseSaved<Record<string, unknown>>(STORAGE_KEY, raw, isPlainObject, epoch);
  // Deleted while loading: keep the fresh start.
  if (!isCurrentEpoch(epoch)) return;
  const settings: Partial<SavedSettings> = saved
    ? {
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
        // On unless the saved value is exactly false.
        useBggPlays: saved.useBggPlays !== false,
        wishlistSort: toWishlistSort(saved.wishlistSort),
        matchAppIcon: saved.matchAppIcon === true,
        // Older settings have no roll style: Pure random.
        rollStyle: toRollStyle(saved.rollStyle),
      }
    : {};
  // Changes made before the settings were read go on top.
  set({ ...settings, ...get().unsaved, loaded: true, unsaved: {} });
}

/**
 * Changes a setting and saves. Saved settings that were never read (the read
 * failed at startup, or hasn't finished) are read first, so the change isn't
 * written over the rest of them. A failed save is logged (the change stays
 * for this run).
 */
async function change(edit: Partial<SavedSettings>): Promise<void> {
  const { setState: set, getState: get } = useSettingsStore;
  const epoch = dataEpoch();
  set(edit);
  if (!get().loaded) {
    set({ unsaved: { ...get().unsaved, ...edit } });
    await get().loadSettings();
    // The read joined may have started earlier and failed: try once more.
    if (!get().loaded && isCurrentEpoch(epoch)) await get().loadSettings();
    if (!isCurrentEpoch(epoch)) return;
    if (!get().loaded) {
      console.warn("[storage] Not saving settings: the saved ones couldn't be read.");
      return;
    }
  }
  await persistSettings(get());
}

function persistSettings(state: SettingsState): Promise<void> {
  const {
    bggUsername,
    notRecommendedThreshold,
    dealPriceMode,
    dealsLocalOnly,
    showCollectionWorth,
    showWishlist,
    useBggPlays,
    wishlistSort,
    matchAppIcon,
    rollStyle,
  } = state;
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
        useBggPlays,
        wishlistSort,
        matchAppIcon,
        rollStyle,
      })
    )
  );
}
