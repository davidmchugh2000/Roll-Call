import { Text, View } from 'react-native';
import {
  DEFAULT_WISHLIST_SORT,
  NO_FILTERS,
  PRICE_BANDS,
  WISHLIST_SORTS,
  activeFilterCount,
  priceBandLabel,
  type PriceBand,
  type WishlistFilters,
  type WishlistSort,
} from '@/services/wishlistView';
import { Chip } from '@/components/Chip';
import { ComplexityGroup, FilterGroup, FilterSheet, PlayTimeGroup, PlayersGroup } from '@/components/FilterSheet';
import { Toggle } from '@/components/Toggle';
import { useAppTheme } from '@/theme/useAppTheme';

/**
 * The wishlist's sort and filters, behind the one button beside its search
 * box.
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
  const c = useAppTheme().colors;
  const change = (part: Partial<WishlistFilters>) => onFilters({ ...filters, ...part });
  const toggleBand = (band: PriceBand) =>
    change({
      priceBands: filters.priceBands.includes(band) ? filters.priceBands.filter((b) => b !== band) : [...filters.priceBands, band],
    });
  const changed = sort !== DEFAULT_WISHLIST_SORT || activeFilterCount(filters) > 0;

  return (
    <FilterSheet
      visible={visible}
      onClose={onClose}
      onReset={
        changed
          ? () => {
              onSort(DEFAULT_WISHLIST_SORT);
              onFilters(NO_FILTERS);
            }
          : undefined
      }
      shown={shown}
      loading={loading}
    >
      <FilterGroup title="Sort by">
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
      </FilterGroup>

      <FilterGroup title="Price" note={priceNote}>
        <Chip label="Any" selected={filters.priceBands.length === 0} accessibilityLabel="Any price" onPress={() => change({ priceBands: [] })} />
        {PRICE_BANDS.map((band) => (
          <Chip
            key={band}
            label={priceBandLabel(band, currency, formatAmount)}
            selected={filters.priceBands.includes(band)}
            onPress={() => toggleBand(band)}
          />
        ))}
      </FilterGroup>

      <PlayersGroup playerCount={filters.playerCount} onChange={(playerCount) => change({ playerCount })} />
      <ComplexityGroup
        labels={filters.complexityLabels}
        onChange={(complexityLabels) => change({ complexityLabels })}
        note={complexityNote}
      />
      <PlayTimeGroup
        minTime={filters.minTime}
        maxTime={filters.maxTime}
        onChange={(minTime, maxTime) => change({ minTime, maxTime })}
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
    </FilterSheet>
  );
}
