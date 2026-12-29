import React from 'react';
type Node = { type: unknown; props: Record<string, unknown> };
type ReactTestRenderer = { root: { findAll: (p: (n: Node) => boolean) => Node[] } };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => void) => void;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
import { effectiveWeight, gameMatchesFilters, type RollFilterOptions } from '@/services/rollFilter';
import { complexityLabel } from '@/services/xmlParser';
import { RollResultCard } from '@/components/RollResultCard';
import { ComplexityChip } from '@/components/ComplexityChip';
import { useCollectionStore } from '@/stores/collectionStore';
import type { ComplexityLabel, GameEntry } from '@/types/bgg';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const ALL: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];
const game = (o: Partial<GameEntry> = {}): GameEntry =>
  ({
    bggId: '1', title: 'Catan', thumbnail: '', image: '', minPlayers: 3, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 120,
    averageWeight: 1.5, complexityLabel: 'Light', playerPollData: [], yearPublished: 1995, description: '',
    isExpansion: false, expansionIds: [], enabled: true, source: 'own', ...o,
  }) as GameEntry;
const opts = (labels: ComplexityLabel[]): RollFilterOptions => ({
  playerCount: null, complexityLabels: labels, minTime: 0, maxTime: 480, notRecommendedThreshold: null,
});
const texts = (el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  act(() => { r = create(el); });
  return r.root.findAll((n) => typeof n.type === 'string').map((n) => n.props.children).flat().join('|');
};

describe('complexity: a missing or bad weight is unknown, never Heavy', () => {
  it.each([undefined, null, NaN, Infinity, -1])('weight %p', (w) => {
    const g = game({ averageWeight: w as unknown as number });
    expect(effectiveWeight(g, undefined)).toBe(0);
    expect(gameMatchesFilters(g, undefined, opts(['Heavy']))).toBe(false);
    expect(gameMatchesFilters(g, undefined, opts([...ALL]))).toBe(true);
  });

  it('complexityLabel of NaN is not Heavy', () => {
    expect(complexityLabel(NaN)).toBe('Light');
  });
});

describe('complexity: "Any" is all five labels, even with a repeat', () => {
  it('a saved list with a duplicate still counts as Any only when all five are in it', () => {
    const unknown = game({ averageWeight: 0 });
    expect(gameMatchesFilters(unknown, undefined, opts(['Light', 'Light', 'Medium', 'Heavy', 'Heavy']))).toBe(false);
    expect(gameMatchesFilters(unknown, undefined, opts([...ALL, 'Light']))).toBe(true);
  });
});

describe('the result card shows the complexity Roll filtered by', () => {
  afterEach(() => act(() => useCollectionStore.setState({ gamePrefs: {} })));

  it("shows BGG's label without your own rating", () => {
    expect(texts(<RollResultCard game={game()} playerCount={null} onPress={() => {}} />)).toContain('Light');
  });

  it('shows your own rating when you set one (it is what the filter used)', () => {
    act(() => useCollectionStore.setState({ gamePrefs: { '1': { manualWeight: 4.5 } } }));
    const t = texts(<RollResultCard game={game()} playerCount={null} onPress={() => {}} />);
    expect(t).toContain('Heavy');
    expect(t).not.toMatch(/\|Light\|/);
  });

  it('ignores a stale stored label and goes by the weight', () => {
    const t = texts(<RollResultCard game={game({ averageWeight: 3.9, complexityLabel: 'Light' })} playerCount={null} onPress={() => {}} />);
    expect(t).toContain('Heavy');
  });
});

describe('the game page chip', () => {
  it("shows BGG's weight", () => {
    expect(texts(<ComplexityChip gameId="1" name="Catan" weight={2.3} />)).toContain('Medium Light · 2.3');
  });
  it('shows your rating when you set one', () => {
    expect(texts(<ComplexityChip gameId="1" name="Catan" weight={2.3} yourWeight={4.5} />)).toContain('Heavy · your rating');
  });
  it('opens the chart at your rating, with the BGG weight named', () => {
    let r!: ReactTestRenderer;
    act(() => { r = create(<ComplexityChip gameId="1" name="Catan" weight={2.3} yourWeight={4.5} />); });
    const chip = r.root.findAll((n) => typeof n.props.onPress === 'function')[0];
    act(() => (chip.props.onPress as () => void)());
    const t = r.root.findAll((n) => typeof n.type === 'string').map((n) => n.props.children).flat().join('|');
    expect(t).toContain('Catan · 4.50 of 5 · Heavy · your rating (BGG 2.30)');
  });
});
