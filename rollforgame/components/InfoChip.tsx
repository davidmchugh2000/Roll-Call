import { Text, View } from 'react-native';

/** A small labelled value, e.g. Players / 1–4 players. */
export function InfoChip({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View className="bg-surface rounded-xl px-3 py-2 border border-border">
      <Text className="text-textMuted text-xs mb-0.5">{label}</Text>
      <Text className="text-sm font-semibold" style={{ color: color ?? '#F5F5F5' }}>
        {value}
      </Text>
    </View>
  );
}
