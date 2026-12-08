import { mergeExpansions, stripBasePrefix } from '@/services/expansions';
import { game } from './helpers/fixtures';

const exp = (id: string, title: string, over = {}) => game(id, { title, isExpansion: true, parentGameId: '13', ...over });

describe('stripBasePrefix', () => {
  it('removes the base name prefix only', () => {
    expect(stripBasePrefix('Catan: Seafarers', 'Catan')).toBe('Seafarers');
    expect(stripBasePrefix('catan: Cities', 'Catan')).toBe('Cities');
    expect(stripBasePrefix('Seafarers of Catan', 'Catan')).toBe('Seafarers of Catan');
    expect(stripBasePrefix('Catan: ', 'Catan')).toBe('Catan:');
    expect(stripBasePrefix('Anything', '')).toBe('Anything');
  });
});

describe('mergeExpansions', () => {
  const base = { baseId: '13', baseName: 'Catan' };

  it('marks owned, dedupes by id, and sorts owned first then by name', () => {
    const rows = mergeExpansions({
      ...base,
      ownGames: [exp('3', 'Catan: Seafarers', { yearPublished: 1997 }), game('9', { title: 'Other' })],
      friendGames: [exp('3', 'Catan: Seafarers'), exp('4', 'Catan: Cities & Knights', { yearPublished: 1998 })],
      links: [
        { id: '4', name: 'Catan: Cities & Knights' },
        { id: '5', name: 'Catan: Barbarians' },
        { id: '6', name: 'Another Add-on' },
      ],
    });
    expect(rows.map((r) => [r.id, r.name, r.year, r.owned])).toEqual([
      ['3', 'Seafarers', 1997, true],
      ['6', 'Another Add-on', 0, false],
      ['5', 'Barbarians', 0, false],
      ['4', 'Cities & Knights', 1998, false],
    ]);
  });

  it('ignores expansions of other games and the base itself, and marks a linked owned one', () => {
    const rows = mergeExpansions({
      ...base,
      ownGames: [exp('7', 'Elsewhere', { parentGameId: '99' }), exp('8', 'Linked')],
      friendGames: [],
      links: [{ id: '13', name: 'Catan' }, { id: '7', name: 'Elsewhere' }],
    });
    expect(rows.map((r) => r.id)).toEqual(['7', '8']);
    expect(rows.find((r) => r.id === '7')).toMatchObject({ owned: true });
  });

  it('is empty with no data', () => {
    expect(mergeExpansions({ ...base, ownGames: [], friendGames: [] })).toEqual([]);
  });
});
