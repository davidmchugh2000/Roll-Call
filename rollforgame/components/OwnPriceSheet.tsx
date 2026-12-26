import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ownPriceIn, ownPriceOf, ownPriceText, parsePriceInput, priceInputText } from '@/services/ownPrices';
import { deviceLocale, deviceRegion } from '@/services/prices';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, cardShape, controlShape, primaryButtonShape } from '@/components/Themed';

const SYMBOLS: Record<string, string> = { USD: '$', GBP: '£', EUR: '€', DKK: 'kr', SEK: 'kr' };

/**
 * A small dialog to set, change or remove the user's own price for one game,
 * in the phone's region currency. Nothing changes until Save or Remove. To
 * show it over another Modal, render it inside that Modal (iOS).
 */
export function OwnPriceSheet({
  visible,
  gameId,
  title,
  onClose,
}: {
  visible: boolean;
  gameId: string;
  title: string;
  onClose: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const locale = useMemo(() => deviceLocale(), []);
  const currency = useMemo(() => deviceRegion().currency, []);
  const saved = useOwnPricesStore((s) => ownPriceOf(s.prices, gameId));
  const setPrice = useOwnPricesStore((s) => s.setPrice);
  const clearPrice = useOwnPricesStore((s) => s.clearPrice);
  const [text, setText] = useState('');

  const typed = useRef(false);

  // Start from what is saved each time it opens; a price that loads after
  // that fills in too, unless something was typed.
  useEffect(() => {
    typed.current = false;
  }, [visible, gameId]);
  useEffect(() => {
    if (!visible || typed.current) return;
    const amount = ownPriceIn(saved, currency);
    setText(amount === null ? '' : priceInputText(amount, locale));
  }, [visible, gameId, saved]);

  const amount = parsePriceInput(text);
  const other = saved && saved.currency !== currency ? ownPriceText(saved.amount, saved.currency, locale) : null;

  const save = () => {
    if (amount === null) return;
    setPrice(gameId, amount, currency);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}>
          <View className="bg-surface border-border p-4" style={cardShape(theme)} accessibilityViewIsModal>
            <Heading className="text-textPrimary text-base font-bold mb-3" numberOfLines={2} accessibilityRole="header">
              {title}
            </Heading>
            <View className="flex-row items-center mb-2" style={{ gap: 8 }}>
              <Text className="text-textSecondary text-base font-semibold">
                {SYMBOLS[currency] ?? ''} {currency}
              </Text>
              <TextInput
                value={text}
                onChangeText={(t) => {
                  typed.current = true;
                  setText(t);
                }}
                onSubmitEditing={save}
                keyboardType="decimal-pad"
                autoFocus
                selectTextOnFocus
                placeholder="0"
                placeholderTextColor={c.textMuted}
                accessibilityLabel={`Your price in ${currency}`}
                style={{
                  flex: 1,
                  minHeight: 44,
                  paddingHorizontal: 12,
                  fontSize: 18,
                  color: c.textPrimary,
                  backgroundColor: c.background,
                  ...controlShape(theme),
                  borderColor: c.border,
                }}
              />
            </View>
            {amount === null && text.trim() !== '' && (
              <Text className="text-danger text-xs mb-2" accessibilityLiveRegion="polite">
                Type an amount like {priceInputText(45.5, locale)}, up to a million.
              </Text>
            )}
            <Text className="text-textMuted text-xs mb-4">
              {other ? `You saved ${other} before. ` : ''}Counts instead of the store price in your collection worth and wishlist.
              Kept on this phone only.
            </Text>
            <TouchableOpacity
              onPress={save}
              disabled={amount === null}
              accessibilityRole="button"
              accessibilityLabel="Save"
              accessibilityState={{ disabled: amount === null }}
              style={{
                backgroundColor: c.primary,
                ...primaryButtonShape(theme),
                minHeight: 44,
                justifyContent: 'center',
                alignItems: 'center',
                opacity: amount === null ? 0.5 : 1,
              }}
            >
              <Text style={{ color: c.onPrimary, fontWeight: 'bold', fontSize: 15 }}>Save</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 4 }}
            >
              <Text className="text-link text-sm font-semibold">Cancel</Text>
            </TouchableOpacity>
            {saved && (
              <TouchableOpacity
                onPress={() => {
                  clearPrice(gameId);
                  onClose();
                }}
                accessibilityRole="button"
                accessibilityLabel="Remove your price"
                style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}
              >
                <Text className="text-textMuted text-sm">Remove your price</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
