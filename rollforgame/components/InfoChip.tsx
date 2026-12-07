import { Text, View } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';
import { cardShape } from '@/components/Themed';

/** A small labelled value, e.g. Players / 1–4 players. */
export function InfoChip({ label, value, color }: { label: string; value: string; color?: string }) {
  const theme = useAppTheme();
  return (
    <View className="bg-surface px-3 py-2 border-border" style={cardShape(theme)}>
      <Text className="text-textMuted text-xs mb-0.5">{label}</Text>
      <View className="flex-row items-center" style={{ gap: 5 }}>
        {color ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} /> : null}
        <Text className="text-textPrimary text-sm font-semibold">{value}</Text>
      </View>
    </View>
  );
}
