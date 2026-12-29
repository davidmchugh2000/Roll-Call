import type { ReactNode } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ALL_COMPLEXITY,
  PLAYER_CHIPS,
  playerChipActive,
  playerChipLabel,
  playerChipSpoken,
  toggleLabel,
} from '@/services/rollFilter';
import { Chip } from '@/components/Chip';
import { Heading, primaryButtonShape, readableColumn } from '@/components/Themed';
import { TimeRangeSlider } from '@/components/TimeRangeSlider';
import { complexityColor } from '@/theme/themes';
import { useAppTheme } from '@/theme/useAppTheme';
import type { ComplexityLabel } from '@/types/bgg';

/**
 * The pieces the wishlist's and the collection's "Sort and filter" sheets
 * share. Changes apply at once; the button at the bottom says how many games
 * are left. Colors are set inline: theme classes lose theirs inside a Modal
 * on web.
 */
export function FilterSheet({
  visible,
  onClose,
  onReset,
  shown,
  loading = false,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  /** Left out while there is nothing to reset. */
  onReset?: () => void;
  /** Games left with these filters (and the search). */
  shown: number;
  /** Something the sort or filters use is still loading, so `shown` may grow. */
  loading?: boolean;
  children: ReactNode;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 20, ...readableColumn }}>
          <Heading style={{ color: c.textPrimary, fontSize: 20, flex: 1 }} accessibilityRole="header">
            Sort and filter
          </Heading>
          {onReset && (
            <TouchableOpacity onPress={onReset} hitSlop={12} accessibilityRole="button" accessibilityLabel="Reset sort and filters">
              <Text style={{ color: c.link, fontSize: 14, fontWeight: '600' }}>Reset</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={{ color: c.textMuted, fontSize: 14, fontWeight: '600' }}>Done</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, ...readableColumn }}>
          {children}
        </ScrollView>

        <View style={{ paddingHorizontal: 16, paddingVertical: 12, ...readableColumn }}>
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            style={[primaryButtonShape(theme), { backgroundColor: c.primary, paddingVertical: 14, alignItems: 'center' }]}
          >
            <Text style={{ color: c.onPrimary, fontSize: 16, fontWeight: '700' }}>
              {shown === 0 && loading ? 'Still loading…' : shown === 0 ? 'No games match' : `Show ${shown} ${shown === 1 ? 'game' : 'games'}`}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function PlayersGroup({ playerCount, onChange }: { playerCount: number | null; onChange: (count: number | null) => void }) {
  return (
    <FilterGroup title="Players">
      {PLAYER_CHIPS.map((chip) => {
        const active = playerChipActive(chip, playerCount);
        return (
          <Chip
            key={chip ?? 'any'}
            role="radio"
            label={playerChipLabel(chip)}
            selected={active}
            accessibilityLabel={playerChipSpoken(chip)}
            onPress={() => onChange(active ? null : chip)}
          />
        );
      })}
    </FilterGroup>
  );
}

export function ComplexityGroup({
  labels,
  onChange,
  note,
}: {
  labels: ComplexityLabel[];
  onChange: (labels: ComplexityLabel[]) => void;
  note?: string | null;
}) {
  const theme = useAppTheme();
  const any = labels.length === ALL_COMPLEXITY.length;
  return (
    <FilterGroup title="Complexity" note={note}>
      <Chip label="Any" selected={any} accessibilityLabel="Any complexity" onPress={() => onChange(ALL_COMPLEXITY)} />
      {ALL_COMPLEXITY.map((label) => (
        <Chip
          key={label}
          label={label}
          selected={!any && labels.includes(label)}
          dotColor={complexityColor(theme, label)}
          accessibilityLabel={`${label} complexity`}
          onPress={() => onChange(toggleLabel(labels, label))}
        />
      ))}
    </FilterGroup>
  );
}

export function PlayTimeGroup({
  minTime,
  maxTime,
  onChange,
}: {
  minTime: number;
  maxTime: number;
  onChange: (minTime: number, maxTime: number) => void;
}) {
  return (
    <>
      <GroupTitle>Play time</GroupTitle>
      <TimeRangeSlider
        minTime={minTime}
        maxTime={maxTime}
        onChange={(min, max) => {
          // The slider reports every move, also within one stop.
          if (min !== minTime || max !== maxTime) onChange(min, max);
        }}
      />
    </>
  );
}

function GroupTitle({ children }: { children: string }) {
  const c = useAppTheme().colors;
  return (
    <Text
      style={{ color: c.textMuted, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 6 }}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

export function FilterGroup({ title, note, children }: { title: string; note?: string | null; children: ReactNode }) {
  const c = useAppTheme().colors;
  return (
    <View style={{ marginBottom: 18 }}>
      <GroupTitle>{title}</GroupTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
      {note && <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 6 }}>{note}</Text>}
    </View>
  );
}
