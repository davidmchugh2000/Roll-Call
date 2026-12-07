import { Text, TouchableOpacity, View } from 'react-native';
import { useThemeStore } from '@/stores/themeStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { THEME_IDS, THEMES, type Theme, type ThemeChoice } from '@/theme/themes';

type Option = { choice: ThemeChoice; name: string; previews: Theme[] };

const OPTIONS: Option[] = [
  { choice: 'system', name: 'Match system', previews: [THEMES.midnight, THEMES.daylight] },
  ...THEME_IDS.map((id) => ({ choice: id, name: THEMES[id].name, previews: [THEMES[id]] })),
];

/** Settings → Appearance: a grid of theme swatches; tapping one applies it at once. */
export function AppearancePicker() {
  const choice = useThemeStore((s) => s.choice);
  const setChoice = useThemeStore((s) => s.setChoice);
  const theme = useAppTheme();

  return (
    <View className="flex-row flex-wrap" style={{ marginHorizontal: -5 }} accessibilityRole="radiogroup">
      {OPTIONS.map((o) => {
        const selected = o.choice === choice;
        return (
          <View key={o.choice} style={{ width: '33.333%', padding: 5 }}>
            <TouchableOpacity
              onPress={() => setChoice(o.choice)}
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
  );
}
