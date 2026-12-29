import { Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '@/theme/useAppTheme';
import { DiceIcon } from '@/components/DiceIcon';

type IconName = keyof typeof Ionicons.glyphMap;

function tabIcon(active: IconName, inactive: IconName) {
  return ({ focused, color, size }: { focused: boolean; color: string; size: number }) => (
    <Ionicons name={focused ? active : inactive} size={size ?? 24} color={color} />
  );
}

// Drawn, not from the icon font, so it can never show as a missing-character box.
function rollIcon({ focused, color, size }: { focused: boolean; color: string; size: number }) {
  return <DiceIcon outline={!focused} size={size ?? 24} color={color} />;
}

// The navigator's 49 is too short for Android's taller label text under a thick
// theme border: the bottoms of the labels end up behind a three-button bar.
const ANDROID_TAB_HEIGHT = 54;

export default function TabLayout() {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      // Android's Back button: from another tab to Roll, from Roll out of the app.
      // Without these it goes to the first tab in the bar, Search.
      initialRouteName="index"
      backBehavior="initialRoute"
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.colors.background },
        tabBarStyle: {
          backgroundColor: theme.colors.tabBar,
          borderTopColor: theme.colors.border,
          borderTopWidth: theme.shape.borderWidth,
          // A set height replaces the navigator's own, so the inset is added here.
          ...(Platform.OS === 'android' && { height: ANDROID_TAB_HEIGHT + theme.shape.borderWidth + insets.bottom }),
        },
        tabBarActiveTintColor: theme.colors.tabActive,
        tabBarInactiveTintColor: theme.colors.textMuted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        // At large text sizes "Collection" was cut short. An iPhone never scales these.
        tabBarAllowFontScaling: false,
      }}
    >
      <Tabs.Screen name="search" options={{ title: 'Search', tabBarIcon: tabIcon('search', 'search-outline') }} />
      <Tabs.Screen name="index" options={{ title: 'Roll', tabBarIcon: rollIcon }} />
      <Tabs.Screen name="collection" options={{ title: 'Collection', tabBarIcon: tabIcon('library', 'library-outline') }} />
      <Tabs.Screen name="friends" options={{ title: 'Friends', tabBarIcon: tabIcon('people', 'people-outline') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: tabIcon('settings', 'settings-outline') }} />
    </Tabs>
  );
}
