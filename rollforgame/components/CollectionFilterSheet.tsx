import { useState } from 'react';
import {
  COLLECTION_SORTS,
  NO_COLLECTION_FILTERS,
  collectionFilterCount,
  type CollectionFilters,
  type CollectionSort,
} from '@/services/collectionView';
import { Chip } from '@/components/Chip';
import { ComplexityGroup, FilterGroup, FilterSheet, PlayTimeGroup, PlayersGroup } from '@/components/FilterSheet';
import { MechanismModal } from '@/components/MechanismModal';

/** The collection's sort and filters, behind the one button beside its search box. */
export function CollectionFilterSheet({
  visible,
  onClose,
  sort,
  onSort,
  filters,
  onFilters,
  shown,
  hasRatings,
  mechanisms,
}: {
  visible: boolean;
  onClose: () => void;
  sort: CollectionSort;
  onSort: (sort: CollectionSort) => void;
  filters: CollectionFilters;
  onFilters: (filters: CollectionFilters) => void;
  /** Games left with these filters (and the search). */
  shown: number;
  /** Without any rating of your own, "My rating" is left out. */
  hasRatings: boolean;
  /** The mechanisms of the games in the collection. */
  mechanisms: string[];
}) {
  const [mechanismsOpen, setMechanismsOpen] = useState(false);
  const change = (part: Partial<CollectionFilters>) => onFilters({ ...filters, ...part });
  const picked = filters.mechanisms.length;
  const toggleMechanism = (m: string) =>
    change({ mechanisms: filters.mechanisms.includes(m) ? filters.mechanisms.filter((x) => x !== m) : [...filters.mechanisms, m] });
  const changed = sort !== 'name' || collectionFilterCount(filters) > 0;

  return (
    <FilterSheet
      visible={visible}
      onClose={onClose}
      onReset={
        changed
          ? () => {
              onSort('name');
              onFilters(NO_COLLECTION_FILTERS);
            }
          : undefined
      }
      shown={shown}
    >
      <FilterGroup title="Sort by">
        {COLLECTION_SORTS.filter(({ key }) => key !== 'rated' || hasRatings).map(({ key, label, spoken }) => (
          <Chip
            key={key}
            role="radio"
            label={label}
            selected={sort === key}
            accessibilityLabel={`Sort by ${spoken}`}
            onPress={() => onSort(key)}
          />
        ))}
      </FilterGroup>

      <PlayersGroup playerCount={filters.playerCount} onChange={(playerCount) => change({ playerCount })} />
      <ComplexityGroup labels={filters.complexityLabels} onChange={(complexityLabels) => change({ complexityLabels })} />
      <PlayTimeGroup
        minTime={filters.minTime}
        maxTime={filters.maxTime}
        onChange={(minTime, maxTime) => change({ minTime, maxTime })}
      />

      {(mechanisms.length > 0 || picked > 0) && (
        <>
          <FilterGroup title="Mechanism">
            <Chip
              label={picked > 0 ? `${picked} selected` : 'Any'}
              role="button"
              selected={picked > 0}
              accessibilityLabel={`Mechanism: ${picked > 0 ? `${picked} selected` : 'any'}`}
              accessibilityHint="Opens the mechanism list"
              onPress={() => setMechanismsOpen(true)}
            />
          </FilterGroup>
          {/* Inside the sheet, so iPhone can show it on top of the sheet. */}
          <MechanismModal
            visible={mechanismsOpen}
            onClose={() => setMechanismsOpen(false)}
            mechanisms={mechanisms}
            selected={filters.mechanisms}
            onToggle={toggleMechanism}
            onClear={() => change({ mechanisms: [] })}
          />
        </>
      )}
    </FilterSheet>
  );
}
