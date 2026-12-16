import { Text, TouchableOpacity, View } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';
import { cardShape } from '@/components/Themed';

type Props = {
  name: string;
  year: number;
  /** BGG rank; omitted for games found online that aren't in the bundled index. */
  rank?: number;
  /** "Owned" or "Sam has it"; nothing when no one has it. */
  badge?: string | null;
  onPress: () => void;
};

export function SearchResultRow({ name, year, rank, badge, onPress }: Props) {
  const theme = useAppTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      className="flex-row items-center bg-surface px-4 py-3 mb-2 border-border"
      style={cardShape(theme)}
    >
      <View className="flex-1 pr-3">
        <Text className="text-textPrimary text-base font-semibold" numberOfLines={2}>
          {name}
        </Text>
        {year !== 0 && <Text className="text-textMuted text-xs mt-0.5">{year < 0 ? `${-year} BC` : year}</Text>}
        {badge ? (
          <Text
            style={{ color: badge === 'Owned' ? theme.colors.success : theme.colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: 2 }}
            numberOfLines={1}
          >
            {badge}
          </Text>
        ) : null}
      </View>
      {rank ? (
        <View className="bg-surfaceAlt rounded-full px-2.5 py-1">
          <Text className="text-textSecondary text-xs font-semibold">#{rank.toLocaleString()}</Text>
        </View>
      ) : (
        <Text className="text-textMuted text-xs">Unranked</Text>
      )}
    </TouchableOpacity>
  );
}
