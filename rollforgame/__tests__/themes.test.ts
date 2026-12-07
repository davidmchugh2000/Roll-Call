import {
  THEMES,
  THEME_IDS,
  CLASS_COLOR_KEYS,
  complexityColor,
  hexToRgbTriplet,
  isThemeChoice,
  resolveTheme,
  themeCssVariables,
} from '@/theme/themes';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('themes', () => {
  it('has every theme listed with matching ids', () => {
    expect(Object.keys(THEMES).sort()).toEqual([...THEME_IDS].sort());
    for (const id of THEME_IDS) expect(THEMES[id].id).toBe(id);
  });

  it('gives every theme the same color keys, all #RRGGBB where classes use them', () => {
    const keys = Object.keys(THEMES.midnight.colors).sort();
    for (const id of THEME_IDS) {
      expect(Object.keys(THEMES[id].colors).sort()).toEqual(keys);
      for (const k of CLASS_COLOR_KEYS) expect(THEMES[id].colors[k]).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });

  // WCAG AA for normal text (4.5:1). The app uses small text everywhere, so no
  // large-text exemption.
  describe.each(THEME_IDS)('%s contrast', (id) => {
    const c = THEMES[id].colors;
    const pairs: [string, string, string][] = [
      ['textPrimary on background', c.textPrimary, c.background],
      ['textPrimary on surface', c.textPrimary, c.surface],
      ['textSecondary on background', c.textSecondary, c.background],
      ['textSecondary on surface', c.textSecondary, c.surface],
      ['textSecondary on surfaceAlt', c.textSecondary, c.surfaceAlt],
      ['textMuted on background', c.textMuted, c.background],
      ['textMuted on surface', c.textMuted, c.surface],
      ['textMuted on tabBar', c.textMuted, c.tabBar],
      ['tabActive on tabBar', c.tabActive, c.tabBar],
      ['onPrimary on primary', c.onPrimary, c.primary],
      ['onAccent on accent', c.onAccent, c.accent],
      ['link on surface', c.link, c.surface],
      ['link on background', c.link, c.background],
      ['danger on surface', c.danger, c.surface],
      ['success on surface', c.success, c.surface],
      ['warning on surface', c.warning, c.surface],
      ['onCover on every cover', c.onCover, c.cover.reduce((worst, x) => (contrast(c.onCover, x) < contrast(c.onCover, worst) ? x : worst))],
    ];
    it.each(pairs)('%s is at least 4.5:1', (_name, fg, bg) => {
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('resolves choices, with Match system following the phone', () => {
    expect(resolveTheme('tabletop', 'light').id).toBe('tabletop');
    expect(resolveTheme('system', 'light').id).toBe('daylight');
    expect(resolveTheme('system', 'dark').id).toBe('midnight');
    expect(resolveTheme('system', null).id).toBe('midnight');
  });

  it('validates choices', () => {
    expect(isThemeChoice('system')).toBe(true);
    expect(isThemeChoice('pop')).toBe(true);
    expect(isThemeChoice('neon')).toBe(false);
    expect(isThemeChoice(undefined)).toBe(false);
  });

  it('turns colors into CSS variable triplets', () => {
    expect(hexToRgbTriplet('#22C3DD')).toBe('34 195 221');
    expect(() => hexToRgbTriplet('red')).toThrow();
    const v = themeCssVariables(THEMES.midnight);
    expect(v['--color-primary']).toBe('34 195 221');
    expect(Object.keys(v)).toHaveLength(CLASS_COLOR_KEYS.length);
  });

  it('colors complexity green, amber, red', () => {
    const t = THEMES.midnight;
    expect(complexityColor(t, 'Light')).toBe(t.colors.weightLight);
    expect(complexityColor(t, 'Medium Light')).toBe(t.colors.weightLight);
    expect(complexityColor(t, 'Medium')).toBe(t.colors.weightMedium);
    expect(complexityColor(t, 'Heavy')).toBe(t.colors.weightHeavy);
    expect(complexityColor(t, null)).toBe(t.colors.textMuted);
  });
});
