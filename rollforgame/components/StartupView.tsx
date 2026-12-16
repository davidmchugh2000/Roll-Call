import { ActivityIndicator, Text, View } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';

/**
 * What shows while fonts and saved data load at startup, instead of a blank
 * screen once the native splash hides. Until the saved theme is known it is
 * just the background (the default theme is dark, like the splash), so a
 * Daylight player never sees a dark screen with words on it first.
 */
export function StartupView({ themeReady }: { themeReady: boolean }) {
  const c = useAppTheme().colors;
  return (
    <View
      style={{ flex: 1, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center' }}
      accessible={themeReady}
      accessibilityLabel={themeReady ? 'Roll For Game is loading' : undefined}
      accessibilityRole={themeReady ? 'progressbar' : undefined}
      testID="startup-view"
    >
      {themeReady && (
        <>
          <Text style={{ color: c.textPrimary, fontSize: 22, fontWeight: '700', marginBottom: 16 }}>Roll For Game</Text>
          <ActivityIndicator color={c.primary} />
        </>
      )}
    </View>
  );
}
