import '../global.css';
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSettingsStore } from '@/stores/settingsStore';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';

export default function RootLayout() {
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const bggUsername = useSettingsStore((s) => s.bggUsername);
  const loadFromCache = useCollectionStore((s) => s.loadFromCache);
  const syncCollection = useCollectionStore((s) => s.syncCollection);
  const loadFriends = useFriendsStore((s) => s.loadFriends);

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

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="game/[id]"
          options={{ presentation: 'modal', headerShown: false }}
        />
      </Stack>
    </>
  );
}
