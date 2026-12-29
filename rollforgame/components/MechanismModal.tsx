import { useEffect, useState } from 'react';
import { FlatList, Modal, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClearTextButton, CLEAR_TEXT_ROOM } from '@/components/ClearTextButton';
import { TEXT_LINK_HIT_SLOP } from '@/components/IconButton';
import { controlShape, readableColumn } from '@/components/Themed';
import { useAppTheme } from '@/theme/useAppTheme';

/** The searchable list of mechanisms to filter by, for Roll and the collection. */
export function MechanismModal({
  visible,
  onClose,
  mechanisms,
  selected,
  onToggle,
  onClear,
}: {
  visible: boolean;
  onClose: () => void;
  mechanisms: string[];
  selected: string[];
  onToggle: (mechanism: string) => void;
  onClear: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const [search, setSearch] = useState('');
  // Each opening starts with the whole list.
  useEffect(() => {
    if (!visible) setSearch('');
  }, [visible]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {/* Android draws a sheet under the status and navigation bars; an iPhone sheet starts below them. */}
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={Platform.OS === 'android' ? ['top', 'bottom'] : []}>
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: c.border, ...readableColumn }}>
          <TouchableOpacity
            onPress={onClear}
            hitSlop={TEXT_LINK_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Clear mechanisms"
          >
            <Text style={{ color: c.danger, fontSize: 14, fontWeight: '600' }}>Clear</Text>
          </TouchableOpacity>
          <Text style={{ color: c.textPrimary, fontSize: 17, fontWeight: '700' }}>Mechanism</Text>
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button">
            <Text style={{ color: c.link, fontSize: 16, fontWeight: '600' }}>Done</Text>
          </TouchableOpacity>
        </View>

        {/* Search */}
        <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: c.border, ...readableColumn }}>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search mechanisms…"
            placeholderTextColor={c.textMuted}
            style={{ backgroundColor: c.surface, color: c.textPrimary, ...controlShape(theme), paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, borderColor: c.border, ...CLEAR_TEXT_ROOM }}
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="none"
            clearButtonMode="while-editing"
          />
          <ClearTextButton value={search} onClear={() => setSearch('')} label="Clear mechanism search" right={12} />
        </View>

        {/* List */}
        <FlatList
          data={mechanisms.filter((m) => m.toLowerCase().includes(search.toLowerCase()))}
          keyExtractor={(item) => item}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={readableColumn}
          renderItem={({ item }) => {
            const active = selected.includes(item);
            return (
              <TouchableOpacity
                onPress={() => onToggle(item)}
                accessibilityRole="checkbox"
                accessibilityLabel={item}
                accessibilityState={{ checked: active }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: c.surface }}
              >
                <Text style={{ color: active ? c.primaryText : c.textPrimary, fontSize: 15 }}>{item}</Text>
                {active && <Text style={{ color: c.primaryText, fontSize: 16 }}>✓</Text>}
              </TouchableOpacity>
            );
          }}
          ListFooterComponent={
            selected.length > 0 ? (
              <TouchableOpacity onPress={onClear} style={{ padding: 16 }} accessibilityRole="button">
                <Text style={{ color: c.danger, fontSize: 14, fontWeight: '600' }}>Clear all</Text>
              </TouchableOpacity>
            ) : null
          }
        />
      </SafeAreaView>
    </Modal>
  );
}
