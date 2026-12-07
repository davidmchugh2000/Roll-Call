import { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { complexityLabel } from '@/services/xmlParser';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { cardShape } from '@/components/Themed';
import { ComplexitySheet } from '@/components/ComplexitySheet';

/**
 * The Complexity chip on the game page, with a small chevron: tapping it
 * opens the Complexity sheet (a ramp of effort to learn with this game and
 * the player's shelf on it). Looks like InfoChip otherwise.
 */
export function ComplexityChip({ gameId, name, weight }: { gameId: string; name: string; weight: number }) {
  const theme = useAppTheme();
  const [open, setOpen] = useState(false);
  const label = complexityLabel(weight);
  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Complexity ${label}, ${weight.toFixed(1)} of 5. Show how it compares`}
        className="bg-surface px-3 py-2 border-border"
        style={cardShape(theme)}
      >
        <Text className="text-textMuted text-xs mb-0.5">Complexity</Text>
        <View className="flex-row items-center" style={{ gap: 5 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: complexityColor(theme, label) }} />
          <Text className="text-textPrimary text-sm font-semibold">{`${label} · ${weight.toFixed(1)}`}</Text>
          <Ionicons name="chevron-forward" size={13} color={theme.colors.textMuted} />
        </View>
      </TouchableOpacity>
      <ComplexitySheet visible={open} onClose={() => setOpen(false)} gameId={gameId} name={name} weight={weight} />
    </>
  );
}
