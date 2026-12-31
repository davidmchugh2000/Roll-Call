import { useState } from 'react';
import { FlatList, Image, Modal, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { thumbUri } from '@/services/expansionThumbs';
import { controlShape } from '@/components/Themed';
import { OwnPriceSheet } from '@/components/OwnPriceSheet';
import { useAppTheme } from '@/theme/useAppTheme';
import { DiceIcon } from '@/components/DiceIcon';

export type UnpricedGame = { bggId: string; title: string; thumbnail: string };

/**
 * A sheet listing games BoardGamePrices has no price for (collection worth,
 * where a sold-out game with a known price isn't one, and the wishlist, where
 * sold-out ones are). Each row opens the game page; `onOpen` gets the id after
 * the sheet starts closing. "Add price" sets the user's own price over the
 * list; the game then drops out of `games`.
 */
export function UnpricedSheet({
  visible,
  games,
  pricing = false,
  onClose,
  onOpen,
}: {
  visible: boolean;
  games: readonly UnpricedGame[];
  /** Prices are being looked up again, so an empty list doesn't mean everything has one. */
  pricing?: boolean;
  onClose: () => void;
  onOpen: (game: UnpricedGame) => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const n = games.length;
  // Kept after closing, so the dialog doesn't empty while it fades out.
  const [editing, setEditing] = useState<UnpricedGame | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: c.textPrimary, fontSize: 20, fontWeight: '700', flex: 1, paddingRight: 12 }} accessibilityRole="header">
            {n > 0 ? `${n} without a price` : pricing ? 'Checking prices…' : 'Every game has a price now.'}
          </Text>
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={{ color: c.textMuted, fontSize: 14, fontWeight: '600' }}>Done</Text>
          </TouchableOpacity>
        </View>
        {n > 0 && (
          <Text style={{ color: c.textMuted, fontSize: 12, paddingHorizontal: 16, marginBottom: 12 }}>
            No store BoardGamePrices checks has these for sale in your region right now, often because they are sold out or out of print.
            Prices are checked again in a few hours.
          </Text>
        )}
        <FlatList
          data={games}
          keyExtractor={(g) => g.bggId}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
          style={{ backgroundColor: c.background }}
          renderItem={({ item }) => {
            const uri = thumbUri(item.thumbnail);
            return (
              <View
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
                <TouchableOpacity
                  onPress={() => {
                    onClose();
                    onOpen(item);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  accessibilityHint="Opens the game page"
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
                >
                  {uri ? (
                    <Image source={{ uri }} style={{ width: 44, height: 44 }} resizeMode="cover" />
                  ) : (
                    <View style={{ width: 44, height: 44, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                      <DiceIcon size={22} color={c.textMuted} />
                    </View>
                  )}
                  <Text style={{ color: c.textPrimary, fontWeight: '600', flex: 1, paddingHorizontal: 12 }} numberOfLines={1}>
                    {item.title}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setEditing(item);
                    setEditorOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Add your price for ${item.title}`}
                  style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
                >
                  <Text style={{ color: c.link, fontSize: 14, fontWeight: '600' }}>Add price</Text>
                </TouchableOpacity>
              </View>
            );
          }}
        />
        {/* Inside this Modal: iOS can't show a second one beside it. */}
        {editing && (
          <OwnPriceSheet visible={editorOpen} gameId={editing.bggId} title={editing.title} onClose={() => setEditorOpen(false)} />
        )}
      </SafeAreaView>
    </Modal>
  );
}
