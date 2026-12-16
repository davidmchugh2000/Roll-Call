import { FlatList, Image, Modal, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { thumbUri } from '@/services/expansionThumbs';
import { controlShape } from '@/components/Themed';
import { useAppTheme } from '@/theme/useAppTheme';

export type UnpricedGame = { bggId: string; title: string; thumbnail: string };

/**
 * A sheet listing games BoardGamePrices has no price for (collection worth
 * and the wishlist). Each row opens the game page; `onOpen` gets the id after
 * the sheet starts closing.
 */
export function UnpricedSheet({
  visible,
  games,
  onClose,
  onOpen,
}: {
  visible: boolean;
  games: readonly UnpricedGame[];
  onClose: () => void;
  onOpen: (game: UnpricedGame) => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const n = games.length;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: c.textPrimary, fontSize: 20, fontWeight: '700' }} accessibilityRole="header">
            {n} without a price
          </Text>
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={{ color: c.textMuted, fontSize: 14, fontWeight: '600' }}>Done</Text>
          </TouchableOpacity>
        </View>
        <Text style={{ color: c.textMuted, fontSize: 12, paddingHorizontal: 16, marginBottom: 12 }}>
          No store BoardGamePrices checks has these for sale in your region right now, often because they are out of print.
          Prices are checked again in a few hours.
        </Text>
        <FlatList
          data={games}
          keyExtractor={(g) => g.bggId}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
          style={{ backgroundColor: c.background }}
          renderItem={({ item }) => {
            const uri = thumbUri(item.thumbnail);
            return (
              <TouchableOpacity
                onPress={() => {
                  onClose();
                  onOpen(item);
                }}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                accessibilityHint="Opens the game page"
                style={{
                  backgroundColor: theme.colors.surface,
                  ...controlShape(theme),
                  borderColor: theme.colors.border,
                  marginBottom: 6,
                  flexDirection: 'row',
                  alignItems: 'center',
                  overflow: 'hidden',
                }}
              >
                {uri ? (
                  <Image source={{ uri }} style={{ width: 44, height: 44 }} resizeMode="cover" />
                ) : (
                  <View style={{ width: 44, height: 44, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontSize: 18 }}>🎲</Text>
                  </View>
                )}
                <Text style={{ color: c.textPrimary, fontWeight: '600', flex: 1, paddingHorizontal: 12 }} numberOfLines={1}>
                  {item.title}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}
