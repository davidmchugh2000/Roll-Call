import { useMemo, type ReactNode } from 'react';
import { View } from 'react-native';
import { vars } from 'nativewind';
import { StatusBar } from 'expo-status-bar';
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider } from '@react-navigation/native';
import { themeCssVariables } from './themes';
import { useAppTheme } from './useAppTheme';

/**
 * Wraps the app so every Tailwind color class (bg-surface, text-primary…)
 * follows the active theme. Classes read CSS variables; this sets them.
 */
export function ThemeRoot({ children }: { children: ReactNode }) {
  const theme = useAppTheme();
  const cssVars = useMemo(() => vars(themeCssVariables(theme)), [theme]);
  const navTheme = useMemo(() => {
    const base = theme.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: theme.dark,
      colors: {
        ...base.colors,
        primary: theme.colors.primary,
        background: theme.colors.background,
        card: theme.colors.tabBar,
        text: theme.colors.textPrimary,
        border: theme.colors.border,
        notification: theme.colors.accent,
      },
    };
  }, [theme]);

  return (
    <NavigationThemeProvider value={navTheme}>
      <View style={[{ flex: 1, backgroundColor: theme.colors.background }, cssVars]}>
        <StatusBar style={theme.dark ? 'light' : 'dark'} />
        {children}
      </View>
    </NavigationThemeProvider>
  );
}
