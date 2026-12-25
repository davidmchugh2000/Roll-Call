import { Alert, Image, Text, TouchableOpacity, View } from 'react-native';
import { APP_ICON_PREVIEWS, applyAppIcon, canChangeAppIcon, themeIcon } from '@/services/appIcon';
import { useSettingsStore } from '@/stores/settingsStore';
import { Toggle } from '@/components/Toggle';
import { cardShape } from '@/components/Themed';
import { useThemeStore } from '@/stores/themeStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { THEME_IDS, THEMES, type Theme, type ThemeChoice } from '@/theme/themes';

type Option = { choice: ThemeChoice; name: string; previews: Theme[] };

const OPTIONS: Option[] = [
  { choice: 'system', name: 'Match system', previews: [THEMES.midnight, THEMES.daylight] },
  ...THEME_IDS.map((id) => ({ choice: id, name: THEMES[id].name, previews: [THEMES[id]] })),
];

/**
 * Settings → Appearance: a grid of theme swatches; tapping one applies it at
 * once. On iPhone, a switch below lets the app icon follow the theme.
 */
export function AppearancePicker() {
  const choice = useThemeStore((s) => s.choice);
  const setChoice = useThemeStore((s) => s.setChoice);
  const matchAppIcon = useSettingsStore((s) => s.matchAppIcon);
  const theme = useAppTheme();

  const pick = async (next: ThemeChoice) => {
    setChoice(next);
    if (matchAppIcon && canChangeAppIcon() && !(await applyAppIcon(themeIcon(next)))) alertIconFailed();
  };

  return (
    <>
      <View className="flex-row flex-wrap" style={{ marginHorizontal: -5 }} accessibilityRole="radiogroup">
        {OPTIONS.map((o) => {
          const selected = o.choice === choice;
          return (
            <View key={o.choice} style={{ width: '33.333%', padding: 5 }}>
              <TouchableOpacity
                onPress={() => pick(o.choice)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${o.name} theme`}
                testID={`theme-option-${o.choice}`}
              >
                <View
                  style={{
                    height: 64,
                    flexDirection: 'row',
                    overflow: 'hidden',
                    borderRadius: theme.shape.radiusSmall,
                    borderWidth: selected ? 2.5 : 1,
                    borderColor: selected ? theme.colors.primary : theme.colors.border,
                  }}
                >
                  {o.previews.map((p) => (
                    <View key={p.id} style={{ flex: 1, padding: 7, gap: 5, backgroundColor: p.colors.background }}>
                      <View style={{ height: 8, width: '80%', borderRadius: 3, backgroundColor: p.colors.surface, borderWidth: 1, borderColor: p.colors.border }} />
                      <View style={{ height: 8, width: '55%', borderRadius: 3, backgroundColor: p.colors.surface, borderWidth: 1, borderColor: p.colors.border }} />
                      <View style={{ marginTop: 'auto', alignSelf: 'flex-end', width: 12, height: 12, borderRadius: 6, backgroundColor: p.colors.primary }} />
                    </View>
                  ))}
                </View>
                <Text
                  className={`text-xs mt-1.5 ${selected ? 'text-textPrimary font-bold' : 'text-textSecondary'}`}
                  numberOfLines={1}
                >
                  {o.name}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
      {canChangeAppIcon() ? <MatchIconRow choice={choice} /> : null}
    </>
  );
}

function alertIconFailed() {
  Alert.alert("Couldn't change the app icon", 'Try again in a moment.');
}

/** "Match app icon to theme", with the icon the current theme gives. */
function MatchIconRow({ choice }: { choice: ThemeChoice }) {
  const matchAppIcon = useSettingsStore((s) => s.matchAppIcon);
  const setMatchAppIcon = useSettingsStore((s) => s.setMatchAppIcon);
  const theme = useAppTheme();

  const toggle = async () => {
    const next = !matchAppIcon;
    setMatchAppIcon(next);
    if (await applyAppIcon(next ? themeIcon(choice) : null)) return;
    setMatchAppIcon(!next);
    alertIconFailed();
  };

  return (
    <View
      className="flex-row items-center bg-surface border-border px-4 py-3 mt-3"
      style={[cardShape(theme), { gap: 12 }]}
    >
      <Image
        source={APP_ICON_PREVIEWS[themeIcon(choice) ?? 'Regular']}
        style={{ width: 40, height: 40, borderRadius: 9 }}
        accessible={false}
      />
      <Text className="text-textPrimary font-semibold flex-1">Match app icon to theme</Text>
      <Toggle value={matchAppIcon} onValueChange={toggle} accessibilityLabel="Match app icon to theme" />
    </View>
  );
}
