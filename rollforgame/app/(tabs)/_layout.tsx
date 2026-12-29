import { Tabs } from 'expo-router';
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

export default function TabLayout() {
  const theme = useAppTheme();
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
        },
        tabBarActiveTintColor: theme.colors.tabActive,
        tabBarInactiveTintColor: theme.colors.textMuted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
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
