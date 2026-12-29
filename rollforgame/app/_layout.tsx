import '../global.css';
import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { useFonts } from 'expo-font';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces';
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka';
import { Cinzel_700Bold } from '@expo-google-fonts/cinzel';
import { useSettingsStore } from '@/stores/settingsStore';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useThemeStore } from '@/stores/themeStore';
import { ThemeRoot } from '@/theme/ThemeRoot';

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
  const [themeReady, setThemeReady] = useState(() => useThemeStore.persist.hasHydrated());
  useEffect(() => {
    if (themeReady) return;
    const unsub = useThemeStore.persist.onFinishHydration(() => setThemeReady(true));
    if (useThemeStore.persist.hasHydrated()) setThemeReady(true);
    return unsub;
  }, [themeReady]);

  // On app start: load persisted settings and friends from AsyncStorage.
  // bggUsername is '' until loadSettings() resolves, so collection hydration
  // is handled by the [bggUsername] effect below once it becomes available.
  useEffect(() => {
    async function init() {
      await loadSettings();
      await loadFriends();
    }
    init();
  }, []);

  // Whenever the username becomes available (first load or change), hydrate
  // the collection from cache then kick off a background sync if stale.
  useEffect(() => {
    if (bggUsername) {
      loadFromCache(bggUsername);
      syncCollection(bggUsername); // non-blocking background sync
    }
  }, [bggUsername]);

  if (!themeReady || (!fontsLoaded && !fontError)) return null;

  return (
    <ThemeRoot>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="game/[id]"
          options={{ presentation: 'modal', headerShown: false }}
        />
      </Stack>
    </ThemeRoot>
  );
}
