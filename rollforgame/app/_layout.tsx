import '../global.css';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka/600SemiBold';
import { Cinzel_700Bold } from '@expo-google-fonts/cinzel/700Bold';
import { useSettingsStore } from '@/stores/settingsStore';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { THEME_STORAGE_KEY, useThemeStore } from '@/stores/themeStore';
import { FILTERS_STORAGE_KEY, useFilterStore } from '@/stores/filterStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useBggPlaysStore } from '@/stores/bggPlaysStore';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { ThemeRoot } from '@/theme/ThemeRoot';
import { StartupView } from '@/components/StartupView';
import { settleWithin, whenHydrated } from '@/services/safeStorage';

/**
 * Longest the startup gate waits for saved data. Past it the app opens with
 * whatever has loaded (the rest fills in when it arrives), so a stuck read can
 * never leave a blank screen (review H2).
 */
const STARTUP_TIMEOUT_MS = 8000;

// A deep link opened from cold (rollforgame://game/13, rollforgame://friend/sam)
// still has the tabs underneath, so Back has somewhere to go.
export const unstable_settings = { initialRouteName: '(tabs)' };

export default function RootLayout() {
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const bggUsername = useSettingsStore((s) => s.bggUsername);
  const loadFromCache = useCollectionStore((s) => s.loadFromCache);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const loadFriends = useFriendsStore((s) => s.loadFriends);

  // Heading fonts for the themes (body text stays on the system font). If a
  // font fails to load, headings fall back to the system font.
  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_700Bold,
    Fraunces_600SemiBold,
    Fredoka_600SemiBold,
    Cinzel_700Bold,
  });
  // Wait for the saved theme so the app doesn't flash Midnight first.
  // whenHydrated also opens on a failed hydration or after a timeout, so a
  // damaged saved theme falls back to the default instead of a blank screen.
  const [themeReady, setThemeReady] = useState(() => useThemeStore.persist.hasHydrated());
  useEffect(() => {
    if (themeReady) return;
    let live = true;
    whenHydrated(useThemeStore.persist, THEME_STORAGE_KEY).then(() => {
      if (live) setThemeReady(true);
    });
    return () => {
      live = false;
    };
  }, [themeReady]);

  // Wait for saved settings, filters, friends and the cached collection before showing
  // any screen, so existing users never see Roll's "Go to Settings" first.
  const [dataReady, setDataReady] = useState(false);
  // The username whose cached collection is loaded (by init or the effect below).
  const hydratedUser = useRef<string | null>(null);

  // Syncs whatever is stale (24 h), in the background: your collection
  // first, then friends one at a time. Both stores guard against overlap.
  async function backgroundRefresh() {
    const username = useSettingsStore.getState().bggUsername;
    if (username) await syncCollection(username);
    void useBggPlaysStore.getState().refresh();
    await useFriendsStore.getState().refreshStaleFriends();
  }

  // On app start: load persisted settings, friends and the cached collection.
  useEffect(() => {
    async function init() {
      const load = async () => {
        const friendsLoaded = loadFriends();
        await loadSettings();
        const username = useSettingsStore.getState().bggUsername;
        hydratedUser.current = username || null;
        await Promise.all([
          friendsLoaded,
          usePlaysStore.getState().loadPlays(),
          useBggPlaysStore.getState().load(),
          useOwnPricesStore.getState().loadPrices(),
          useRollHistoryStore.getState().loadHistory(),
          // With no username this still loads hand-added and custom games (review M4).
          loadFromCache(username || ''),
          whenHydrated(useFilterStore.persist, FILTERS_STORAGE_KEY),
        ]);
      };
      // Unreadable or slow saved data: start with what loaded rather than not at all.
      await settleWithin(load(), STARTUP_TIMEOUT_MS);
      setDataReady(true);
    }
    init();
  }, []);

  // Coming back to the app: refresh anything that went stale meanwhile.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !dataReady) return;
      // Does nothing once loaded; retries a startup read that failed.
      void useOwnPricesStore.getState().loadPrices();
      backgroundRefresh();
    });
    return () => sub.remove();
  }, [dataReady]);

  // Once ready, and whenever the username changes in Settings: load that
  // user's cached collection if needed, then sync in the background.
  useEffect(() => {
    if (!dataReady) return;
    if (!bggUsername) {
      hydratedUser.current = null;
      // "Change username": hand-added games are kept under no username again.
      // After "Delete all my data" there is no active user and nothing to load.
      if (useCollectionStore.getState().activeUser) loadFromCache('');
    } else if (bggUsername !== hydratedUser.current) {
      hydratedUser.current = bggUsername;
      loadFromCache(bggUsername);
    }
    backgroundRefresh(); // non-blocking background sync
  }, [dataReady, bggUsername]);

  // expo-splash-screen isn't installed (adding it changes native config), so
  // the native splash hides on the first frame; show a themed loading view
  // rather than a blank screen until everything is ready.
  if (!themeReady || !dataReady || (!fontsLoaded && !fontError)) return <StartupView themeReady={themeReady} />;

  return (
    <ThemeRoot>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        {/* Pushed screens, not modals: iOS only offers swipe-from-the-edge-to-go-back on a pushed screen. */}
        <Stack.Screen name="game/[id]" />
        <Stack.Screen name="friend/[name]" />
        <Stack.Screen name="wishlist" />
        <Stack.Screen name="restore" />
      </Stack>
    </ThemeRoot>
  );
}
