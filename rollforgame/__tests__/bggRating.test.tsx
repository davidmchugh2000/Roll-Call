import React from 'react';
// react-test-renderer comes with jest-expo and has no bundled types.
type Node = { type: unknown; props: Record<string, unknown> };
type ReactTestRenderer = { root: { findAll: (p: (n: Node) => boolean) => Node[] } };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => void) => void;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
import { formatRating, parseThings } from '@/services/xmlParser';
import { toCatalogDetails } from '@/services/catalogDetails';
import { RollResultCard } from '@/components/RollResultCard';
import { thingItem } from './helpers/fixtures';
import type { GameEntry } from '@/types/bgg';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('BGG rating (1 to 10) on the game card', () => {
  it('formats one decimal and hides missing or invalid ratings', () => {
    expect(formatRating(7.856)).toBe('7.9');
    expect(formatRating(10)).toBe('10.0');
    expect(formatRating(undefined)).toBeNull();
    expect(formatRating(0)).toBeNull();
    expect(formatRating(NaN)).toBeNull();
  });

  it('reads the average from game details, and none when BGG has no ratings', () => {
    const xml = `<items><item type="boardgame" id="1"><name type="primary" value="A"/>
      <statistics><ratings><average value="7.62"/><averageweight value="2.3"/></ratings></statistics></item>
      <item type="boardgame" id="2"><name type="primary" value="B"/>
      <statistics><ratings><average value="0"/><averageweight value="0"/></ratings></statistics></item></items>`;
    const [a, b] = parseThings(xml);
    expect(toCatalogDetails(a).rating).toBeCloseTo(7.62);
    expect(toCatalogDetails(b).rating).toBeUndefined();
    expect(toCatalogDetails(thingItem('3')).rating).toBeUndefined();
  });

  it('shows "★ 7.9" on the roll result card, and nothing without a rating', () => {
    const game = {
      bggId: '1', title: 'Wingspan', yearPublished: 2019, image: '', minPlayers: 1, maxPlayers: 5,
      minPlaytime: 40, maxPlaytime: 70, averageWeight: 2.4, complexityLabel: 'Medium', source: 'own', bggRating: 7.86,
    } as unknown as GameEntry;
    const text = (g: GameEntry) => {
      let r!: ReactTestRenderer;
      act(() => { r = create(<RollResultCard game={g} playerCount={null} onPress={() => {}} />); });
      return r.root.findAll((n) => typeof n.type === 'string').map((n) => n.props.children).flat().join('|');
    };
    expect(text(game)).toContain('★ 7.9');
    expect(text({ ...game, bggRating: undefined })).not.toContain('★');
  });

  it('the large card adds players, how it plays at your count, and skips what is unknown', () => {
    const game = {
      bggId: '1', title: 'Wingspan', yearPublished: 2019, image: '', minPlayers: 1, maxPlayers: 5,
      minPlaytime: 0, maxPlaytime: 0, averageWeight: 2.4, complexityLabel: 'Medium', source: 'own', bggRating: 7.86,
      playerPollData: [{ numPlayers: '3', best: 20, recommended: 5, notRecommended: 1 }],
    } as unknown as GameEntry;
    const text = (playerCount: number | null, reason?: string) => {
      let r!: ReactTestRenderer;
      act(() => { r = create(<RollResultCard large game={game} playerCount={playerCount} reason={reason} onPress={() => {}} />); });
      return r.root.findAll((n) => typeof n.type === 'string').map((n) => n.props.children).flat().join('|');
    };
    expect(text(3)).toContain('2019 · Best with 3');
    expect(text(3)).toContain('1–5 players');
    expect(text(3)).toContain('★ 7.9');
    expect(text(3)).not.toContain('Unknown');
    expect(text(null)).not.toContain('Best with');
    expect(text(null, 'Shares Hand Management')).toContain('Shares Hand Management');
  });
});
