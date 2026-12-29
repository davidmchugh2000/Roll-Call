import { Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '@/theme/useAppTheme';
import { cardShape } from '@/components/Themed';
import { MIN_TARGET } from '@/components/IconButton';
import type { QuickAddState } from '@/hooks/useQuickAdd';

type Props = {
  name: string;
  year: number;
  /** BGG rank; omitted for games found online that aren't in the bundled index. */
  rank?: number;
  /** "Owned" or "Sam has it"; nothing when no one has it. */
  badge?: string | null;
  /** On the user's BGG wishlist: a small "Wishlist" tag beside the badge. */
  wishlisted?: boolean;
  onPress: () => void;
  /** Whether it is in the collection, for the add button or check mark at the end of the row. */
  collection: QuickAddState;
  onAdd: () => void;
  onUndo: () => void;
};

export function SearchResultRow({ name, year, rank, badge, wishlisted, onPress, collection, onAdd, onUndo }: Props) {
  const theme = useAppTheme();
  const yearText = year === 0 ? null : year < 0 ? `${-year} BC` : String(year);
  // Spelled out: iOS would otherwise read the gift icon's character too.
  const spoken = [name, yearText, badge, wishlisted && 'Wishlist', rank ? `Rank ${rank}` : 'Unranked'].filter(Boolean).join(', ');
  const slot = { width: MIN_TARGET, minHeight: MIN_TARGET, marginRight: 4, alignItems: 'center', justifyContent: 'center' } as const;
  // Two buttons side by side: one inside the other can't be reached with VoiceOver.
  return (
    <View className="flex-row items-center bg-surface mb-2 border-border" style={cardShape(theme)}>
      <TouchableOpacity
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        className="flex-1 flex-row items-center pl-4 pr-1 py-3"
      >
        <View className="flex-1 pr-3">
          <Text className="text-textPrimary text-base font-semibold" numberOfLines={2}>
            {name}
          </Text>
          {yearText && <Text className="text-textMuted text-xs mt-0.5">{yearText}</Text>}
          {badge || wishlisted ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: 10, marginTop: 2 }}>
              {badge ? (
                <Text
                  style={{ color: badge === 'Owned' ? theme.colors.success : theme.colors.textSecondary, fontSize: 12, fontWeight: '600', flexShrink: 1 }}
                  numberOfLines={1}
                >
                  {badge}
                </Text>
              ) : null}
              {wishlisted ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons
                    name="gift-outline"
                    size={12}
                    color={theme.colors.primaryText}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text style={{ color: theme.colors.primaryText, fontSize: 12, fontWeight: '600' }}>Wishlist</Text>
                </View>
              ) : null}
            </View>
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
      {collection === 'owned' ? (
        // Nothing to do here; the row already says "Owned".
        <View style={slot} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="checkmark" size={22} color={theme.colors.textMuted} />
        </View>
      ) : (
        <TouchableOpacity
          onPress={collection === 'added' ? onUndo : onAdd}
          accessibilityRole="button"
          accessibilityLabel={collection === 'added' ? `Undo adding ${name}` : `Add ${name} to my collection`}
          accessibilityState={{ selected: collection === 'added' }}
          style={slot}
        >
          <Ionicons
            name={collection === 'added' ? 'checkmark-circle' : 'add-circle-outline'}
            size={28}
            color={collection === 'added' ? theme.colors.success : theme.colors.primaryText}
          />
        </TouchableOpacity>
      )}
    </View>
  );
}
