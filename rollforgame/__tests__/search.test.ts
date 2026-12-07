import {
  normalize,
  stripLeadingThe,
  editDistance,
  maxEditsFor,
  buildSearchIndex,
  searchIndex,
  searchCatalog,
  getCatalogIndex,
  getCatalogGame,
  type IndexRow,
} from '@/services/search';

describe('normalize', () => {
  it.each([
    ['Brass: Birmingham', 'brass birmingham'],
    ['ORLÉANS', 'orleans'],
    ['Bärenpark', 'barenpark'],
    ['Gùgōng', 'gugong'],
    ['Khôra: Rise of an Empire', 'khora rise of an empire'],
    ['Straße', 'strasse'],
    ['Sæson', 'saeson'],
    ['Hjørne', 'hjorne'],
    ["Rubik's Cage", 'rubiks cage'],
    ['Rubik’s Cage', 'rubiks cage'],
    ['Dune: Imperium – Uprising', 'dune imperium uprising'],
    ['Mind MGMT: The Psychic Espionage “Game”', 'mind mgmt the psychic espionage game'],
    ['Lords & Ladies', 'lords and ladies'],
    ['T-Rex', 't rex'],
    ['CO₂: Second Chance', 'co2 second chance'],
    ['Bullet♥︎', 'bullet'],
    ['  7   Wonders  ', '7 wonders'],
    ['Labyrinth: The War on Terror, 2001 – ?', 'labyrinth the war on terror 2001'],
    ['Οι Άποικοι του Κατάν', 'οι αποικοι του καταν'],
    ['!!!', ''],
  ])('%s -> %s', (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });
});

describe('stripLeadingThe', () => {
  it('drops only a leading "the" word', () => {
    expect(stripLeadingThe('the castles of burgundy')).toBe('castles of burgundy');
    expect(stripLeadingThe('theme park')).toBe('theme park');
    expect(stripLeadingThe('the')).toBe('the');
    expect(stripLeadingThe('lord of the rings')).toBe('lord of the rings');
  });
});

describe('editDistance', () => {
  it('counts insertions, deletions and substitutions', () => {
    expect(editDistance('kitten', 'sitting', 5)).toBe(3);
    expect(editDistance('catan', 'catan', 2)).toBe(0);
    expect(editDistance('catan', 'cattan', 2)).toBe(1);
    expect(editDistance('catan', 'catn', 2)).toBe(1);
    expect(editDistance('catan', 'katan', 2)).toBe(1);
  });

  it('counts a swap of adjacent letters as one edit', () => {
    expect(editDistance('tikcet', 'ticket', 2)).toBe(1);
    expect(editDistance('ab', 'ba', 2)).toBe(1);
  });

  it('gives up past the bound', () => {
    expect(editDistance('kitten', 'sitting', 2)).toBe(3);
    expect(editDistance('abc', 'abcdefgh', 1)).toBe(2);
    expect(editDistance('azerty', 'qwerty', 1)).toBe(2);
  });

  it('compares with the closest prefix in prefix mode', () => {
    expect(editDistance('gloomh', 'gloomhaven', 1, true)).toBe(0);
    expect(editDistance('glomh', 'gloomhaven', 1, true)).toBe(1);
    expect(editDistance('gloomhavn', 'gloomhaven', 2, true)).toBe(1);
    expect(editDistance('wingsp', 'wingspan', 1, true)).toBe(0);
    expect(editDistance('wnigsp', 'wingspan', 1, true)).toBe(1);
    expect(editDistance('xyzw', 'wingspan', 1, true)).toBe(2);
    // Target shorter than the query.
    expect(editDistance('catann', 'catan', 1, true)).toBe(1);
  });

  it('handles long words', () => {
    const a = 'x'.repeat(100);
    expect(editDistance(a, `${a}y`, 2)).toBe(1);
    expect(editDistance('catan', 'catan', 1)).toBe(0);
  });
});

describe('maxEditsFor', () => {
  it('allows no typos in short words and more in longer ones', () => {
    expect(maxEditsFor(3)).toBe(0);
    expect(maxEditsFor(4)).toBe(1);
    expect(maxEditsFor(6)).toBe(1);
    expect(maxEditsFor(7)).toBe(2);
  });
});

describe('searchIndex', () => {
  const rows: IndexRow[] = [
    [224517, 'Brass: Birmingham', 2018, 1],
    [174430, 'Gloomhaven', 2017, 4],
    [266192, 'Wingspan', 2019, 30],
    [84876, 'The Castles of Burgundy', 2011, 20],
    [9209, 'Ticket to Ride', 2004, 200],
    [14996, 'Ticket to Ride: Europe', 2005, 150],
    [30549, 'Pandemic', 2008, 120],
    [161936, 'Pandemic Legacy: Season 1', 2015, 3],
    [13, 'Catan', 1995, 500],
    [1234, 'Catacombs', 2010, 900],
    [926, 'Caylus', 2005, 250],
    [167791, 'Terraforming Mars', 2016, 7],
    [120677, 'Terra Mystica', 2012, 40],
    [28143, 'Race for the Galaxy', 2007, 100],
    [233078, 'Twilight Imperium: Fourth Edition', 2017, 8],
    [12333, 'Twilight Struggle', 2005, 18],
    [104162, 'Descent: Journeys in the Dark (Second Edition)', 2012, 140],
    [36218, 'Dominion', 2008, 130],
    [131357, 'Coup', 2012, 600],
    [62219, 'Orléans', 2014, 60],
    [5000, 'T-Rex Roar', 2020, 3000],
    [5001, 'Rex: Final Days of an Empire', 2012, 400],
    [5002, 'The Game', 2015, 700],
    [5003, 'Game of Thrones', 2011, 300],
    [5004, "Rubik's Race", 1982, 9000],
    [5005, 'Lords & Ladies', 2010, 8000],
  ];
  const index = buildSearchIndex(rows);
  const names = (q: string, limit?: number) => searchIndex(index, q, limit).map((r) => r.name);

  it('returns nothing for empty or punctuation-only queries', () => {
    expect(searchIndex(index, '')).toEqual([]);
    expect(searchIndex(index, '   ')).toEqual([]);
    expect(searchIndex(index, '::')).toEqual([]);
  });

  it('returns catalog fields with the match kind', () => {
    const [top] = searchIndex(index, 'brass');
    expect(top).toEqual({
      id: '224517',
      name: 'Brass: Birmingham',
      year: 2018,
      rank: 1,
      match: 'prefix',
      edits: 0,
    });
  });

  it('puts an exact name first, even over a better-ranked prefix match', () => {
    const results = names('pandemic');
    expect(results.slice(0, 2)).toEqual(['Pandemic', 'Pandemic Legacy: Season 1']);
    expect(searchIndex(index, 'pandemic')[0].match).toBe('exact');
  });

  it('ranks whole-name prefix matches by BGG rank', () => {
    expect(names('terra').slice(0, 2)).toEqual(['Terraforming Mars', 'Terra Mystica']);
    expect(names('ticket to r').slice(0, 2)).toEqual(['Ticket to Ride: Europe', 'Ticket to Ride']);
  });

  it('is case, accent and punctuation insensitive', () => {
    expect(names('ORLEANS')[0]).toBe('Orléans');
    expect(names('orléans')[0]).toBe('Orléans');
    expect(names('brass birmingham')[0]).toBe('Brass: Birmingham');
    expect(names('brass:birmingham')[0]).toBe('Brass: Birmingham');
    expect(names('rubiks')[0]).toBe("Rubik's Race");
    expect(names("rubik's")[0]).toBe("Rubik's Race");
  });

  it('treats a leading "the" as optional on both sides', () => {
    expect(names('castles of burgundy')[0]).toBe('The Castles of Burgundy');
    expect(names('the castles')[0]).toBe('The Castles of Burgundy');
    expect(searchIndex(index, 'castles of burgundy')[0].match).toBe('exact');
    expect(names('the game')[0]).toBe('The Game');
    expect(names('game')[0]).toBe('The Game');
  });

  it('matches word prefixes anywhere in the name', () => {
    expect(names('birm')).toEqual(['Brass: Birmingham']);
    expect(names('mars')).toEqual(['Terraforming Mars']);
    expect(names('journeys dark')).toEqual(['Descent: Journeys in the Dark (Second Edition)']);
  });

  it('prefers words in order over words in any order', () => {
    // Both twilight games have a word starting with "s"... only one in order.
    const results = searchIndex(index, 'galaxy race');
    expect(results.map((r) => r.name)).toEqual(['Race for the Galaxy']);
    expect(results[0].match).toBe('words');
    expect(names('twi str')).toEqual(['Twilight Struggle']);
  });

  it('needs every query word to match', () => {
    expect(names('twilight edition')).toEqual(['Twilight Imperium: Fourth Edition']);
    expect(names('twilight banana')).toEqual([]);
  });

  it('matches "&" and "and"', () => {
    expect(names('lords and')[0]).toBe('Lords & Ladies');
    expect(names('lords & ladies')[0]).toBe('Lords & Ladies');
  });

  it('matches the query or name typed without spaces', () => {
    expect(names('trex')[0]).toBe('T-Rex Roar');
    expect(names('brassbir')[0]).toBe('Brass: Birmingham');
    expect(names('ticketto')[0]).toBe('Ticket to Ride: Europe');
  });

  it('matches initials for short one-word queries', () => {
    expect(names('ttr').slice(0, 2)).toEqual(['Ticket to Ride: Europe', 'Ticket to Ride']);
    expect(names('cob')[0]).toBe('The Castles of Burgundy');
    expect(names('tcob')[0]).toBe('The Castles of Burgundy');
    expect(names('rftg')[0]).toBe('Race for the Galaxy');
    // Not for long queries, which are words, not initials.
    expect(names('rftgxyz')).toEqual([]);
  });

  it('tolerates typos, ranked below real matches', () => {
    expect(names('glomhaven')[0]).toBe('Gloomhaven');
    expect(names('gloomhavn')[0]).toBe('Gloomhaven');
    expect(names('wingpsan')[0]).toBe('Wingspan');
    expect(names('tikcet to ride').slice(0, 2)).toEqual(['Ticket to Ride', 'Ticket to Ride: Europe']);
    expect(names('dominoin')[0]).toBe('Dominion');
    const typo = searchIndex(index, 'glomhaven')[0];
    expect(typo.match).toBe('fuzzy');
    expect(typo.edits).toBe(1);
  });

  it('tolerates typos while the word is still being typed', () => {
    expect(names('glomh')[0]).toBe('Gloomhaven');
    expect(names('wnigs')[0]).toBe('Wingspan');
  });

  it('orders typo matches by fewest typos', () => {
    // "catan" exact; "catacombs" is one edit from the prefix "catan" -> "cata".
    const results = searchIndex(index, 'catan');
    expect(results[0]).toMatchObject({ name: 'Catan', match: 'exact' });
    expect(results.map((r) => r.name)).toContain('Catacombs');
    expect(results.findIndex((r) => r.name === 'Catacombs')).toBeGreaterThan(0);
  });

  it('does not use typos for short words', () => {
    expect(names('cuop')).toEqual(['Coup']);
    expect(names('cou')).toEqual(['Coup']);
    expect(names('cpu')).toEqual([]);
  });

  it('skips typo matching once exact matches fill the limit', () => {
    // With a limit of 1 the exact "Catan" fills the list: no fuzzy pass.
    expect(searchIndex(index, 'catan', 1).map((r) => r.match)).toEqual(['exact']);
  });

  it('respects the limit', () => {
    expect(searchIndex(index, 't', 3)).toHaveLength(3);
  });

  it('accepts CatalogGame objects as well as rows', () => {
    const idx = buildSearchIndex([{ id: '1', name: 'Azul', year: 2017, rank: 50 }]);
    expect(searchIndex(idx, 'azu').map((r) => r.id)).toEqual(['1']);
  });

  it('skips games whose name normalizes to nothing', () => {
    const idx = buildSearchIndex([[1, '???', 2000, 1]]);
    expect(idx.entries).toHaveLength(0);
  });
});

describe('bundled catalog', () => {
  it('loads the bundled index', () => {
    const idx = getCatalogIndex();
    expect(idx.entries.length).toBeGreaterThan(50);
    expect(getCatalogIndex()).toBe(idx);
  });

  it('finds well-known games', () => {
    expect(searchCatalog('brass birm')[0].name).toBe('Brass: Birmingham');
    expect(searchCatalog('gloomhaven')[0].name).toBe('Gloomhaven');
    expect(searchCatalog('glomhaven')[0].name).toBe('Gloomhaven');
  });

  it('looks games up by id', () => {
    expect(getCatalogGame('174430')?.name).toBe('Gloomhaven');
    expect(getCatalogGame('not-an-id')).toBeUndefined();
  });

  it('is fast enough to run on every keystroke', () => {
    const idx = getCatalogIndex();
    const queries = ['t', 'ti', 'tic', 'tick', 'ticke', 'ticket', 'ticket t', 'ticket to', 'glomhavn', 'the castles', 'wingpsan', 'zzzzzz', 'a', 'star wars rebellion'];
    // Warm up the JIT, then time.
    for (const q of queries) searchIndex(idx, q);
    const start = Date.now();
    const rounds = 5;
    for (let i = 0; i < rounds; i++) for (const q of queries) searchIndex(idx, q);
    const perQuery = (Date.now() - start) / (rounds * queries.length);
    // Typically a few ms in Node; generous bound for slow CI machines.
    expect(perQuery).toBeLessThan(50);
  });
});
