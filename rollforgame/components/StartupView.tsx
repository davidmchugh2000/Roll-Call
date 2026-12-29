import { ActivityIndicator, Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useAppTheme } from '@/theme/useAppTheme';
import type { ThemeId } from '@/theme/themes';

/**
 * The logo and app name in each theme's colors and heading font, on a
 * transparent square laid out like assets/splash-icon.png.
 */
export const LOADING_ART: Record<ThemeId, ImageSourcePropType> = {
  midnight: require('@/assets/loading/Midnight.png'),
  daylight: require('@/assets/loading/Daylight.png'),
  tabletop: require('@/assets/loading/Tabletop.png'),
  pop: require('@/assets/loading/Pop.png'),
  dungeon: require('@/assets/loading/Dungeon.png'),
};

/** The three hexes alone, `size` wide: the loading picture without its margins and name. Decorative. */
export function HexLogo({ size }: { size: number }) {
  const theme = useAppTheme();
  // In the 1024 px picture the hexes span 288-736 across and 188-672 down.
  const k = size / 448;
  return (
    <View
      style={{ width: size, height: 484 * k, overflow: 'hidden' }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="hex-logo"
    >
      <Image
        source={LOADING_ART[theme.id]}
        style={{ position: 'absolute', left: -288 * k, top: -188 * k, width: 1024 * k, height: 1024 * k }}
        fadeDuration={0}
      />
    </View>
  );
}

/**
 * What shows while fonts and saved data load at startup, once the native
 * splash hides. The native splash is fixed at build time and shows Midnight,
 * the default theme. Until the saved theme is known this draws the same
 * picture in the same place on iOS (Android's splash logo is smaller), then it
 * changes to the player's theme.
 */
export function StartupView({ themeReady }: { themeReady: boolean }) {
  const theme = useAppTheme();
  const c = theme.colors;
  return (
    <View
      style={{ flex: 1, backgroundColor: c.background }}
      accessible={themeReady}
      accessibilityLabel={themeReady ? 'Roll For Game is loading' : undefined}
      accessibilityRole={themeReady ? 'progressbar' : undefined}
      testID="startup-view"
    >
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <Image
        source={LOADING_ART[theme.id]}
        style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]}
        resizeMode="contain"
        fadeDuration={0}
      />
      {themeReady && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: '20%', alignItems: 'center' }}>
          <ActivityIndicator color={c.primary} />
        </View>
      )}
    </View>
  );
}
