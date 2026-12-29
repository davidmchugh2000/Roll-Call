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
import {
  DEFAULT_WISHLIST_SORT,
  NO_FILTERS,
  PRICE_BANDS,
  WISHLIST_SORTS,
  activeFilterCount,
  filtersByComplexity,
  priceBandLabel,
  type PriceBand,
  type WishlistFilters,
  type WishlistSort,
} from '@/services/wishlistView';
import { Chip } from '@/components/Chip';
import { Heading, primaryButtonShape, readableColumn } from '@/components/Themed';
import { TimeRangeSlider } from '@/components/TimeRangeSlider';
import { Toggle } from '@/components/Toggle';
import { complexityColor } from '@/theme/themes';
import { useAppTheme } from '@/theme/useAppTheme';

/**
 * The wishlist's sort and filters, behind the one button beside its search
 * box. Changes apply at once; the button at the bottom says how many games
 * are left. Colors are set inline: theme classes lose theirs inside a Modal
 * on web.
 */
export function WishlistFilterSheet({
  visible,
  onClose,
  sort,
  onSort,
  filters,
  onFilters,
  shown,
  currency,
  formatAmount,
  hasOwnPrices,
  priceNote,
  complexityNote,
  loading,
}: {
  visible: boolean;
  onClose: () => void;
  sort: WishlistSort;
  onSort: (sort: WishlistSort) => void;
  filters: WishlistFilters;
  onFilters: (filters: WishlistFilters) => void;
  /** Games left with these filters (and the search). */
  shown: number;
  currency: string;
  formatAmount: (amount: number) => string;
  /** Some games have the user's own price; without any, that filter is left out. */
  hasOwnPrices: boolean;
  /** Shown under the chips: still loading, or some couldn't be loaded. */
  priceNote: string | null;
  complexityNote: string | null;
  /** Something the sort or filters use is still loading, so `shown` may grow. */
  loading: boolean;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const change = (part: Partial<WishlistFilters>) => onFilters({ ...filters, ...part });
  const toggleBand = (band: PriceBand) =>
    change({
      priceBands: filters.priceBands.includes(band) ? filters.priceBands.filter((b) => b !== band) : [...filters.priceBands, band],
    });
  const changed = sort !== DEFAULT_WISHLIST_SORT || activeFilterCount(filters) > 0;
  const anyComplexity = !filtersByComplexity(filters);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 20, ...readableColumn }}>
          <Heading style={{ color: c.textPrimary, fontSize: 20, flex: 1 }} accessibilityRole="header">
            Sort and filter
          </Heading>
          {changed && (
            <TouchableOpacity
              onPress={() => {
                onSort(DEFAULT_WISHLIST_SORT);
                onFilters(NO_FILTERS);
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Reset sort and filters"
            >
              <Text style={{ color: c.link, fontSize: 14, fontWeight: '600' }}>Reset</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={{ color: c.textMuted, fontSize: 14, fontWeight: '600' }}>Done</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, ...readableColumn }}>
          <Group title="Sort by">
            {WISHLIST_SORTS.map(({ key, label }) => (
              <Chip
                key={key}
                role="radio"
                label={label}
                selected={sort === key}
                accessibilityLabel={`Sort by ${label}`}
                onPress={() => onSort(key)}
              />
            ))}
          </Group>

          <Group title="Price" note={priceNote}>
            <Chip label="Any" selected={filters.priceBands.length === 0} accessibilityLabel="Any price" onPress={() => change({ priceBands: [] })} />
            {PRICE_BANDS.map((band) => (
              <Chip
                key={band}
                label={priceBandLabel(band, currency, formatAmount)}
                selected={filters.priceBands.includes(band)}
                onPress={() => toggleBand(band)}
              />
            ))}
          </Group>

          <Group title="Players">
            {PLAYER_CHIPS.map((chip) => {
              const active = playerChipActive(chip, filters.playerCount);
              return (
                <Chip
                  key={chip ?? 'any'}
                  role="radio"
                  label={playerChipLabel(chip)}
                  selected={active}
                  accessibilityLabel={playerChipSpoken(chip)}
                  onPress={() => change({ playerCount: active ? null : chip })}
                />
              );
            })}
          </Group>

          <Group
            title="Complexity"
            note={complexityNote}
          >
            <Chip
              label="Any"
              selected={anyComplexity}
              accessibilityLabel="Any complexity"
              onPress={() => change({ complexityLabels: NO_FILTERS.complexityLabels })}
            />
            {ALL_COMPLEXITY.map((label) => (
              <Chip
                key={label}
                label={label}
                selected={!anyComplexity && filters.complexityLabels.includes(label)}
                dotColor={complexityColor(theme, label)}
                accessibilityLabel={`${label} complexity`}
                onPress={() => change({ complexityLabels: toggleLabel(filters.complexityLabels, label) })}
              />
            ))}
          </Group>

          <GroupTitle>Play time</GroupTitle>
          <TimeRangeSlider
            minTime={filters.minTime}
            maxTime={filters.maxTime}
            onChange={(minTime, maxTime) => {
              // The slider reports every move, also within one stop.
              if (minTime !== filters.minTime || maxTime !== filters.maxTime) change({ minTime, maxTime });
            }}
          />

          {(hasOwnPrices || filters.ownPriceOnly) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
              <Text style={{ color: c.textSecondary, fontSize: 14 }}>Only games with your price</Text>
              <Toggle
                accessibilityLabel="Only games with your price"
                value={filters.ownPriceOnly}
                onValueChange={() => change({ ownPriceOnly: !filters.ownPriceOnly })}
              />
            </View>
          )}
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

function Group({ title, note, children }: { title: string; note?: string | null; children: ReactNode }) {
  const c = useAppTheme().colors;
  return (
    <View style={{ marginBottom: 18 }}>
      <GroupTitle>{title}</GroupTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
      {note && <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 6 }}>{note}</Text>}
    </View>
  );
}
