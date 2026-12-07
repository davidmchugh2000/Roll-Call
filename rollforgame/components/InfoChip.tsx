import { Text, View } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';
import { cardShape } from '@/components/Themed';

/** A small labelled value, e.g. Players / 1–4 players. */
export function InfoChip({ label, value, color }: { label: string; value: string; color?: string }) {
  const theme = useAppTheme();
  return (
    <View className="bg-surface px-3 py-2 border-border" style={cardShape(theme)}>
      <Text className="text-textMuted text-xs mb-0.5">{label}</Text>
      <Text className="text-sm font-semibold" style={{ color: color ?? theme.colors.textPrimary }}>
        {value}
      </Text>
    </View>
  );
}
