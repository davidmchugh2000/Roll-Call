import { Platform, type ImageSourcePropType } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { ThemeChoice, ThemeId } from '@/theme/themes';

/**
 * The iPhone app icon that goes with each theme (Settings → Appearance →
 * "Match app icon to theme"). null is the regular icon, which is Midnight's, the
 * default theme. The names must match plugins/withThemeIcons.js, which adds the
 * images to the iOS project.
 *
 * iOS shows its own "You have changed the icon" message on every change and
 * apps can't hide it, so the icon only ever changes right after a tap, never
 * at startup or when the phone switches between light and dark.
 */
const ICON_BY_THEME = {
  midnight: null,
  daylight: 'Daylight',
  tabletop: 'Tabletop',
  pop: 'Pop',
  dungeon: 'Dungeon',
} as const satisfies Record<ThemeId, string | null>;

export type AppIconName = NonNullable<(typeof ICON_BY_THEME)[ThemeId]>;

/** Small copies of the icons for the Settings row. */
export const APP_ICON_PREVIEWS: Record<AppIconName | 'Regular', ImageSourcePropType> = {
  Regular: require('@/assets/theme-icons/preview-Regular.png'),
  Daylight: require('@/assets/theme-icons/preview-Daylight.png'),
  Tabletop: require('@/assets/theme-icons/preview-Tabletop.png'),
  Pop: require('@/assets/theme-icons/preview-Pop.png'),
  Dungeon: require('@/assets/theme-icons/preview-Dungeon.png'),
};

/** The icon for a theme choice; null is the regular icon, which "Match system" keeps. */
export function themeIcon(choice: ThemeChoice): AppIconName | null {
  return choice === 'system' ? null : ICON_BY_THEME[choice];
}

type NativeAppIcon = {
  supportsAlternateIcons: boolean;
  getAppIconName(): string | null;
  setAlternateAppIcon(name: string | null): Promise<string | null>;
};

// Read directly rather than through the expo-alternate-app-icons package,
// whose import throws in a build made before the package was added.
const native: NativeAppIcon | null =
  Platform.OS === 'ios' ? requireOptionalNativeModule<NativeAppIcon>('ExpoAlternateAppIcons') : null;

/** Whether this phone and build can change the icon (iPhone and iPad only). */
export function canChangeAppIcon(): boolean {
  return native?.supportsAlternateIcons === true;
}

// Changes run one at a time, and only the newest request counts, so quick taps
// through the themes end on the last one.
let latest = 0;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Sets the app icon; null restores the regular one. Resolves to false when iOS
 * refuses. Does nothing if that icon is already showing. iOS can report an
 * error for a change it did make (seen in the simulator), so what counts is the
 * icon that shows afterwards.
 */
export function applyAppIcon(name: AppIconName | null): Promise<boolean> {
  if (!native || !canChangeAppIcon()) return Promise.resolve(false);
  const module = native;
  const request = ++latest;
  const run = queue.then(async () => {
    if (request !== latest) return true;
    try {
      if ((module.getAppIconName() ?? null) !== name) await module.setAlternateAppIcon(name);
      return true;
    } catch (error) {
      if ((module.getAppIconName() ?? null) === name) return true;
      console.warn('Changing the app icon failed', error);
      return false;
    }
  });
  queue = run;
  return run;
}
