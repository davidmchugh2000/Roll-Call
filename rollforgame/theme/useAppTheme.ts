import { useColorScheme } from 'react-native';
import { useThemeStore } from '@/stores/themeStore';
import { resolveTheme, type Theme } from './themes';

/** The theme currently drawn, following the player's pick (and the phone for "Match system"). */
export function useAppTheme(): Theme {
  const choice = useThemeStore((s) => s.choice);
  const scheme = useColorScheme();
  return resolveTheme(choice, scheme);
}
