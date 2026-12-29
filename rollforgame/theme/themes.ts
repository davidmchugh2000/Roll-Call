import type { ComplexityLabel } from '@/types/bgg';

/**
 * App themes. Every theme has the same keys, so a screen never needs to know
 * which theme is active: it uses Tailwind classes (bg-surface, text-primary…),
 * which read CSS variables set from these values (see theme/ThemeRoot.tsx), or
 * useAppTheme() where a class can't reach (tab bar options, icons, sliders,
 * placeholder colors, shadows).
 *
 * Keep themes calm: one primary, one accent, no textures. The look comes from
 * color, corner radius, border weight and the heading font only.
 */

export const THEME_IDS = ['midnight', 'daylight', 'tabletop', 'pop', 'dungeon'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
/** What the player picks: a theme, or follow the phone's light/dark setting. */
export type ThemeChoice = ThemeId | 'system';

export const DEFAULT_THEME_CHOICE: ThemeChoice = 'midnight';

export type ThemeColors = {
  /** Screen background. */
  background: string;
  /** Cards, list groups, inputs. */
  surface: string;
  /** Inactive chips, secondary buttons, tracks. */
  surfaceAlt: string;
  /** Bottom tab bar. */
  tabBar: string;
  border: string;
  primary: string;
  /**
   * Primary drawn as text (selected rows, time-step labels): at least 4.5:1 on
   * background and surface. Same as primary except where primary is too light
   * for small text (Meeple Pop).
   */
  primaryText: string;
  /** Pressed/darker primary. */
  primaryDark: string;
  /** Text and icons drawn on primary. */
  onPrimary: string;
  accent: string;
  /** Text drawn on accent. */
  onAccent: string;
  /** Inline links and "Retry"-style text buttons. */
  link: string;
  /** Active tab icon and label. */
  tabActive: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  danger: string;
  success: string;
  warning: string;
  /** Complexity colors: light, medium, heavy. */
  weightLight: string;
  weightMedium: string;
  weightHeavy: string;
  /** Switch and slider thumbs. */
  knob: string;
  /** Edge emphasis (selected chips, primary button border). Same as primary in most themes. */
  strong: string;
  /** Placeholder tiles when a game has no image. */
  cover: readonly string[];
  onCover: string;
  /** Dimmed backdrop behind modals. */
  overlay: string;
};

export type ThemeShape = {
  /** Cards and list groups. */
  radius: number;
  /** Buttons, inputs, thumbnails. */
  radiusSmall: number;
  /** Chips and pills. */
  chipRadius: number;
  borderWidth: number;
  /** CSS box-shadow for cards and primary buttons, or undefined for none. */
  shadow?: string;
};

export type Theme = {
  id: ThemeId;
  name: string;
  description: string;
  /** Dark themes get light status-bar text. */
  dark: boolean;
  colors: ThemeColors;
  shape: ThemeShape;
  /** Heading font family as loaded in app/_layout.tsx, or undefined for the system font. */
  headingFont?: string;
};

export const THEMES: Record<ThemeId, Theme> = {
  midnight: {
    id: 'midnight',
    name: 'Midnight',
    description: 'Dark and calm, with cyan and amber.',
    dark: true,
    colors: {
      background: '#0E1116',
      surface: '#171B22',
      surfaceAlt: '#222832',
      tabBar: '#171B22',
      border: '#2C3440',
      primary: '#22C3DD',
      primaryText: '#22C3DD',
      primaryDark: '#1AA5BD',
      onPrimary: '#04161A',
      accent: '#F5B83D',
      onAccent: '#1A1204',
      link: '#22C3DD',
      tabActive: '#22C3DD',
      textPrimary: '#F2F4F7',
      textSecondary: '#A9B2C0',
      textMuted: '#8590A0',
      danger: '#F87171',
      success: '#34D399',
      warning: '#F5B83D',
      weightLight: '#34D399',
      weightMedium: '#F5B83D',
      weightHeavy: '#F87171',
      knob: '#F2F4F7',
      strong: '#22C3DD',
      cover: ['#2B6F7E', '#7A5C2E', '#3F4F8C', '#6E3A5B', '#3E6B47'],
      onCover: '#F2F4F7',
      overlay: 'rgba(0,0,0,0.6)',
    },
    shape: { radius: 16, radiusSmall: 12, chipRadius: 999, borderWidth: 1 },
    headingFont: 'SpaceGrotesk_700Bold',
  },
  daylight: {
    id: 'daylight',
    name: 'Daylight',
    description: 'Clean and light for bright rooms.',
    dark: false,
    colors: {
      background: '#F6F5F2',
      surface: '#FFFFFF',
      surfaceAlt: '#EEEDE8',
      tabBar: '#FFFFFF',
      border: '#E0DED7',
      primary: '#3B4FD8',
      primaryText: '#3B4FD8',
      primaryDark: '#2E3FB5',
      onPrimary: '#FFFFFF',
      accent: '#B4501A',
      onAccent: '#FFFFFF',
      link: '#3B4FD8',
      tabActive: '#3B4FD8',
      textPrimary: '#1B1D22',
      textSecondary: '#4F5560',
      textMuted: '#62676F',
      danger: '#C03535',
      success: '#0F7A55',
      warning: '#B4501A',
      weightLight: '#0F7A55',
      weightMedium: '#C98A1B',
      weightHeavy: '#C03535',
      knob: '#FFFFFF',
      strong: '#3B4FD8',
      cover: ['#C9D6F2', '#F3D3B8', '#CDE6D5', '#E9C9D8', '#F1E3A6'],
      onCover: '#1B1D22',
      overlay: 'rgba(20,20,30,0.45)',
    },
    shape: {
      radius: 16,
      radiusSmall: 12,
      chipRadius: 999,
      borderWidth: 1,
      shadow: '0px 2px 10px rgba(20, 20, 30, 0.06)',
    },
    headingFont: 'SpaceGrotesk_700Bold',
  },
  tabletop: {
    id: 'tabletop',
    name: 'Tabletop',
    description: 'Deep felt green, walnut and brass.',
    dark: true,
    colors: {
      background: '#0F2119',
      surface: '#173027',
      surfaceAlt: '#213D32',
      tabBar: '#3A2618',
      border: '#2C4A3E',
      primary: '#D9A441',
      primaryText: '#D9A441',
      primaryDark: '#B8862E',
      onPrimary: '#2A1B0E',
      accent: '#E8876B',
      onAccent: '#2A1209',
      link: '#8FD0C8',
      tabActive: '#E7B95A',
      textPrimary: '#F4EEE2',
      textSecondary: '#D9D3C4',
      textMuted: '#AFC2B6',
      danger: '#F29A85',
      success: '#9AD39A',
      warning: '#E7B95A',
      weightLight: '#9AD39A',
      weightMedium: '#E7B95A',
      weightHeavy: '#E8876B',
      knob: '#F4EEE2',
      strong: '#D9A441',
      cover: ['#B04A32', '#2F6585', '#8E6A1F', '#53702E', '#7A4468'],
      onCover: '#FBF3E4',
      overlay: 'rgba(0,0,0,0.6)',
    },
    shape: { radius: 14, radiusSmall: 10, chipRadius: 999, borderWidth: 1 },
    headingFont: 'Fraunces_600SemiBold',
  },
  pop: {
    id: 'pop',
    name: 'Meeple Pop',
    description: 'Bold and playful, with thick outlines.',
    dark: false,
    colors: {
      background: '#FFF4DF',
      surface: '#FFFFFF',
      surfaceAlt: '#FFE7B8',
      tabBar: '#FFFFFF',
      border: '#1A1A1A',
      primary: '#FF5A36',
      primaryText: '#C93A1A',
      primaryDark: '#E0451F',
      onPrimary: '#1A1A1A',
      accent: '#2563EB',
      onAccent: '#FFFFFF',
      link: '#1F4FD1',
      tabActive: '#1A1A1A',
      textPrimary: '#1A1A1A',
      textSecondary: '#3D3A35',
      textMuted: '#5E5A52',
      danger: '#D7263D',
      success: '#0B7A3B',
      warning: '#9A5B00',
      weightLight: '#12A150',
      weightMedium: '#FFC531',
      weightHeavy: '#D7263D',
      knob: '#FFFFFF',
      strong: '#1A1A1A',
      cover: ['#FF5A36', '#5B8CFF', '#FFC531', '#12A150', '#B45CFF'],
      onCover: '#1A1A1A',
      overlay: 'rgba(26,26,26,0.45)',
    },
    shape: {
      radius: 18,
      radiusSmall: 14,
      chipRadius: 999,
      borderWidth: 2.5,
      shadow: '3px 3px 0px #1A1A1A',
    },
    headingFont: 'Fredoka_600SemiBold',
  },
  dungeon: {
    id: 'dungeon',
    name: 'Dungeon',
    description: 'Candlelit fantasy, gold on deep plum.',
    dark: true,
    colors: {
      background: '#15101C',
      surface: '#1F1829',
      surfaceAlt: '#2B2238',
      tabBar: '#1F1829',
      border: '#3A2E4A',
      primary: '#D4A24C',
      primaryText: '#D4A24C',
      primaryDark: '#B5863A',
      onPrimary: '#1B1206',
      accent: '#B58AF0',
      onAccent: '#15101C',
      link: '#D4A24C',
      tabActive: '#D4A24C',
      textPrimary: '#EFE6D2',
      textSecondary: '#BFB3C9',
      textMuted: '#9A8DA8',
      danger: '#E5736B',
      success: '#6FCF97',
      warning: '#D4A24C',
      weightLight: '#6FCF97',
      weightMedium: '#D4A24C',
      weightHeavy: '#E5736B',
      knob: '#EFE6D2',
      strong: '#D4A24C',
      cover: ['#5B2A3C', '#2D3E5C', '#6B5320', '#2F4A3A', '#4A2E66'],
      onCover: '#EFE6D2',
      overlay: 'rgba(0,0,0,0.65)',
    },
    shape: { radius: 6, radiusSmall: 4, chipRadius: 4, borderWidth: 1 },
    headingFont: 'Cinzel_700Bold',
  },
};

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'system' || (typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value));
}

/** The theme to draw for a choice. "system" follows the phone: light → Daylight, else Midnight. */
export function resolveTheme(choice: ThemeChoice, systemScheme: 'light' | 'dark' | null | undefined): Theme {
  if (choice === 'system') return systemScheme === 'light' ? THEMES.daylight : THEMES.midnight;
  return THEMES[choice] ?? THEMES[DEFAULT_THEME_CHOICE as ThemeId];
}

/** "#RRGGBB" → "R G B", the form the Tailwind config's rgb(var(--x) / <alpha>) expects. */
export function hexToRgbTriplet(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Theme colors must be #RRGGBB, got ${hex}`);
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** Colors exposed to Tailwind classes, as CSS variable name → hex. */
export const CLASS_COLOR_KEYS = [
  'background',
  'surface',
  'surfaceAlt',
  'tabBar',
  'border',
  'primary',
  'primaryText',
  'primaryDark',
  'onPrimary',
  'accent',
  'onAccent',
  'link',
  'textPrimary',
  'textSecondary',
  'textMuted',
  'danger',
  'success',
  'warning',
  'weightLight',
  'weightMedium',
  'weightHeavy',
] as const satisfies readonly (keyof ThemeColors)[];

/** CSS variables for a theme, e.g. { '--color-primary': '34 195 221' }. */
export function themeCssVariables(theme: Theme): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of CLASS_COLOR_KEYS) out[`--color-${key}`] = hexToRgbTriplet(theme.colors[key]);
  return out;
}

/** Complexity color for a complexity label: green for light, amber for medium, red for heavy. */
export function complexityColor(theme: Theme, label: ComplexityLabel | null | undefined): string {
  switch (label) {
    case 'Light':
    case 'Medium Light':
      return theme.colors.weightLight;
    case 'Medium':
      return theme.colors.weightMedium;
    case 'Medium Heavy':
    case 'Heavy':
      return theme.colors.weightHeavy;
    default:
      return theme.colors.textMuted;
  }
}

/** "#22C3DD" at 0.13 -> "rgba(34,195,221,0.13)"; other color forms are returned as they are. */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return color;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
}

/** "#RRGGBB" moved `t` (0–1) of the way toward `toward` ("#RRGGBB"). */
export function mixHex(color: string, toward: string, t: number): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(color) || !/^#[0-9a-f]{6}$/i.test(toward)) return color;
  const [a, b] = [rgb(color), rgb(toward)];
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/**
 * The player-count vote bars. Best stands out most against the card (brightest
 * on a dark theme, darkest on a light one), Good is a quieter shade of the same
 * color, and Not recommended is the theme's red. The three also stay apart for
 * red-green color blindness: dark themes deepen the red so it is well below
 * Best, and Meeple Pop uses its blue, because its orange looks like its red.
 * On a light card Good is a pale shade, well apart from Best (4:1 or more),
 * with a thin Best-colored edge (`goodEdge`) so it still shows on the card.
 */
export function voteBarColors(theme: Theme): { best: string; good: string; goodEdge?: string; no: string } {
  const { primary, accent, danger } = theme.colors;
  if (theme.dark) {
    return { best: mixHex(primary, '#FFFFFF', 0.35), good: mixHex(primary, '#000000', 0.2), no: mixHex(danger, '#000000', 0.25) };
  }
  const base = theme.id === 'pop' ? accent : primary;
  const best = mixHex(base, '#000000', 0.3);
  return { best, good: mixHex(base, '#FFFFFF', 0.6), goodEdge: best, no: danger };
}
