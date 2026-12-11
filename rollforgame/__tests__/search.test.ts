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
  MAX_QUERY_CHARS,
  MAX_QUERY_WORDS,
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

describe('whole-title matches outrank longer titles', () => {
  const rows: IndexRow[] = [
    [13, 'Catan', 1995, 622],
    [408727, 'Catan: New Energies', 2024, 7160],
    [278, 'Catan Card Game', 1996, 1405],
    [282853, 'Catan: Starfarers', 2019, 1761],
    [174430, 'Gloomhaven', 2017, 4],
    [291457, 'Gloomhaven: Jaws of the Lion', 2020, 12],
    [68448, '7 Wonders', 2010, 118],
    [173346, '7 Wonders Duel', 2015, 24],
    [1, 'Carta', 2000, 100],
    [2, 'Carcassonne', 2000, 200],
  ];
  const index = buildSearchIndex(rows);
  const names = (q: string) => searchIndex(index, q).map((r) => r.name);

  it('puts "Catan" first for the typo "catann", above "Catan: New Energies"', () => {
    const results = names('catann');
    expect(results[0]).toBe('Catan');
    expect(results).toContain('Catan: New Energies');
    expect(searchIndex(index, 'catann')[0]).toMatchObject({ match: 'fuzzy', edits: 1 });
  });

  it('puts "Catan" first for "catan"', () => {
    expect(names('catan')[0]).toBe('Catan');
  });

  it('puts Gloomhaven first for "gloomhavn"', () => {
    expect(names('gloomhavn')[0]).toBe('Gloomhaven');
  });

  it('keeps 7 Wonders first for "7wonders"', () => {
    expect(names('7wonders')[0]).toBe('7 Wonders');
  });

  it('does not let a short query being typed jump to a one-letter-off title', () => {
    expect(names('carca')[0]).toBe('Carcassonne');
  });

  it('holds on the bundled catalog', () => {
    expect(searchCatalog('catann')[0].name).toBe('Catan');
    expect(searchCatalog('catan')[0].name).toBe('Catan');
    expect(searchCatalog('gloomhavn')[0].name).toBe('Gloomhaven');
    expect(searchCatalog('7wonders')[0].name).toBe('7 Wonders');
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

describe('search edge cases', () => {
  const rows: IndexRow[] = [
    [13, 'Catan', 1995, 500],
    [9209, 'Ticket to Ride', 2004, 200],
    [14996, 'Ticket to Ride: Europe', 2005, 150],
    [1, 'Cafe', 2000, 900],
    [2, 'Cabal', 2001, 901],
    [3, 'Éclair', 2002, 902],
    [4, '7 Wonders', 2010, 21],
    [5, '1830: Railways & Robber Barons', 1986, 400],
    [6, 'カタン', 1995, 600],
    [7, 'ガイア', 2000, 601],
    [8, 'Катан', 1995, 602],
    [9, 'Οι Άποικοι του Κατάν', 1995, 603],
    [10, '卡坦岛', 1995, 604],
    [11, '카탄', 1995, 605],
    [12, 'كاتان', 1995, 606],
    [14, 'Dice 🎲 Throne', 2020, 700],
  ];
  const index = buildSearchIndex(rows);
  const names = (q: string, limit?: number) => searchIndex(index, q, limit).map((r) => r.name);

  describe('empty and tiny queries', () => {
    it.each([
      ['empty', ''],
      ['spaces', '     '],
      ['tab and newline', '\t\n \r\n'],
      ['no-break and ideographic spaces', '\u00a0\u3000\u2003'],
      ['zero-width characters', '\u200b\u200d\ufeff'],
    ])('finds nothing for %s', (_n, q) => {
      expect(searchIndex(index, q)).toEqual([]);
    });

    it('ignores surrounding whitespace', () => {
      expect(names('  \t catan \n')).toEqual(['Catan']);
    });

    it('answers a one-letter query with prefix matches only, never typos', () => {
      const found = names('c');
      expect(found.length).toBeGreaterThan(0);
      for (const r of searchIndex(index, 'c')) {
        expect(r.edits).toBe(0);
        expect(r.name.toLowerCase().split(/[^a-zа-я]+/).some((w) => w.startsWith('c'))).toBe(true);
      }
    });

    it('handles one-character queries in other scripts and accents', () => {
      expect(names('é')[0]).toBe('Éclair');
      // NFKD splits ガ into カ + a voicing mark, so the bare letter also reaches it: fine for typing ahead.
      expect(names('カ')).toEqual(['カタン', 'ガイア']);
      expect(names('卡')).toEqual(['卡坦岛']);
    });

    it('answers one and two letter queries for the whole bundled index quickly', () => {
      for (const q of ['a', 'e', 'z', 'q', '7', 'é', 'ab', 'zz']) {
        const start = Date.now();
        searchCatalog(q);
        expect(Date.now() - start).toBeLessThan(500);
      }
    });
  });

  describe('very long queries', () => {
    it('does not choke on thousands of characters', () => {
      const start = Date.now();
      expect(searchIndex(index, 'a'.repeat(20000))).toEqual([]);
      expect(searchIndex(index, 'ticket '.repeat(3000)).length).toBeLessThanOrEqual(30);
      expect(Date.now() - start).toBeLessThan(1000);
    });

    it('searches only the first part of an overlong query', () => {
      expect(names(`catan ${'x'.repeat(500)}`)).toEqual([]);
      expect(names(`ticket to ride ${' '.repeat(300)}`)).toContain('Ticket to Ride');
      expect(names(`${' '.repeat(300)}catan`)).toEqual(['Catan']);
    });

    it('is fast on the bundled index with hundreds of words', () => {
      const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
      const pasted = 'ticket to ride '.repeat(300);
      const start = Date.now();
      searchCatalog(long);
      searchCatalog(pasted);
      searchCatalog('x'.repeat(10000));
      expect(Date.now() - start).toBeLessThan(1000);
      expect(MAX_QUERY_CHARS).toBeGreaterThanOrEqual(60);
      expect(MAX_QUERY_WORDS).toBeGreaterThanOrEqual(5);
    });

    it('still finds the longest real names', () => {
      const longest = getCatalogIndex().entries.reduce((a, e) => (e.game.name.length > a.length ? e.game.name : a), '');
      expect(searchCatalog(longest)[0]?.name).toBe(longest.length <= MAX_QUERY_CHARS ? longest : searchCatalog(longest)[0]?.name);
      expect(searchCatalog(longest.slice(0, 40)).length).toBeGreaterThan(0);
    });
  });

  describe('emoji and non-Latin input', () => {
    it('finds nothing for emoji alone', () => {
      expect(searchIndex(index, '🎲')).toEqual([]);
      expect(searchIndex(index, '🎲🎲🎲 🔥')).toEqual([]);
      expect(searchIndex(index, '👨‍👩‍👧‍👦')).toEqual([]);
      expect(searchIndex(index, '🇺🇸')).toEqual([]);
    });

    it('ignores emoji next to a real query', () => {
      expect(names('catan 🎲')).toEqual(['Catan']);
      expect(names('🎲catan')).toEqual(['Catan']);
      expect(names('ticket🎲to ride')[0]).toBe('Ticket to Ride');
      expect(names('dice throne')).toEqual(['Dice 🎲 Throne']);
    });

    it('matches names in other scripts', () => {
      expect(names('カタン')).toEqual(['カタン']);
      expect(names('カタ')).toEqual(['カタン']);
      expect(names('卡坦岛')).toEqual(['卡坦岛']);
      expect(names('катан')).toEqual(['Катан']);
      expect(names('КАТАН')).toEqual(['Катан']);
      expect(names('카탄')).toEqual(['카탄']);
      expect(names('كاتان')).toEqual(['كاتان']);
      expect(names('οι αποικοι')).toEqual(['Οι Άποικοι του Κατάν']);
    });

    it('keeps kana with and without voicing marks apart from other kana', () => {
      expect(names('ガイア')).toEqual(['ガイア']);
      expect(names('カタン')).not.toContain('ガイア');
    });

    it('folds full-width Latin letters and digits', () => {
      expect(names('ＣＡＴＡＮ')).toEqual(['Catan']);
      expect(names('７ wonders')[0]).toBe('7 Wonders');
    });

    it('does not throw on lone surrogates, control characters or odd marks', () => {
      for (const q of ['\ud83c', '\udfb2catan', 'cat\u0000an', 'cat\u0301an', '\u202ecatan', 'i\u0307stanbul', '\u0e01\u0e33']) {
        expect(() => searchIndex(index, q)).not.toThrow();
      }
      expect(names('\udfb2catan')).toEqual(['Catan']);
    });

    it('treats non-string input as no query', () => {
      for (const q of [null, undefined, 42, {}, []]) {
        expect(searchIndex(index, q as unknown as string)).toEqual([]);
      }
    });
  });

  describe('numbers', () => {
    it('finds "7 wonders" and "7wonders" with the game first', () => {
      expect(names('7 wonders')[0]).toBe('7 Wonders');
      expect(names('7wonders')[0]).toBe('7 Wonders');
      expect(searchCatalog('7 wonders')[0].name).toBe('7 Wonders');
      expect(searchCatalog('7 wonders')[0].match).toBe('exact');
      expect(searchCatalog('7wonders')[0].name).toBe('7 Wonders');
      expect(searchCatalog('7wonders')[0].match).toBe('exact');
    });

    it('finds games by a number alone', () => {
      expect(names('1830')[0]).toBe('1830: Railways & Robber Barons');
      const bundled = searchCatalog('1830');
      expect(bundled.length).toBeGreaterThan(0);
      expect(bundled[0].name.startsWith('1830')).toBe(true);
    });

    it('does not treat a number as a typo of another number in short strings', () => {
      expect(names('183')).toEqual(['1830: Railways & Robber Barons']);
      expect(names('999')).toEqual([]);
    });

    it('handles digits mixed with words and punctuation', () => {
      expect(names('7-wonders')[0]).toBe('7 Wonders');
      expect(names('1830 railways')[0]).toBe('1830: Railways & Robber Barons');
      expect(names('7')[0]).toBe('7 Wonders');
    });
  });

  describe('punctuation-only queries', () => {
    it.each(['?!...', '---', '()', '“”', '♥', '…', '¿¡', ':::;;;', '*', '.', '/\\', '\\', '[]{}<>', '~`^', "'", '’‘', '+-=', '#@!$%'])(
      'finds nothing for %s',
      (q) => {
        expect(searchIndex(index, q)).toEqual([]);
        expect(searchCatalog(q)).toEqual([]);
      }
    );

    it('reads a lone "&" as the word "and"', () => {
      expect(names('&')).toEqual(['1830: Railways & Robber Barons']);
    });

    it('still handles "&" as "and" inside a query', () => {
      expect(names('robber & barons')).toContain('1830: Railways & Robber Barons');
    });
  });

  describe('limit', () => {
    it.each([
      [0, 0],
      [-1, 0],
      [-100, 0],
      [1, 1],
      [2.9, 2],
      [0.5, 0],
    ])('limit %s returns %s results', (limit, expected) => {
      expect(searchIndex(index, 'ticket', limit)).toHaveLength(expected);
    });

    it('uses the default for NaN and undefined, and no cap for Infinity', () => {
      expect(searchIndex(index, 'ticket', NaN)).toHaveLength(2);
      expect(searchIndex(index, 'ticket', undefined)).toHaveLength(2);
      expect(searchIndex(index, 'ticket', Infinity)).toHaveLength(2);
      expect(searchCatalog('a', NaN)).toHaveLength(30);
      expect(searchCatalog('a', Infinity).length).toBeGreaterThan(30);
    });

    it('never returns more than the limit, and is a prefix of a longer search', () => {
      for (const q of ['a', 'the', 'ticket', 'dun', 'catn', 'zzz']) {
        const big = searchCatalog(q, 100).map((r) => r.id);
        for (const limit of [1, 5, 30, 40]) {
          const got = searchCatalog(q, limit);
          expect(got.length).toBeLessThanOrEqual(limit);
          expect(got.map((r) => r.id)).toEqual(big.slice(0, got.length));
        }
      }
    });

    it('returns at most 30 results by default', () => {
      expect(searchCatalog('a').length).toBe(30);
    });
  });

  describe('stable ordering', () => {
    // Four games that tie on match quality, rank and name length.
    const ties: IndexRow[] = [
      [40, 'Alpha Aaaa', 2000, 10],
      [30, 'Alpha Bbbb', 2000, 10],
      [20, 'Alpha Cccc', 2000, 10],
      [100, 'Alpha Dddd', 2000, 10],
      [10, 'Alpha', 2000, 10],
    ];
    const ids = (rowsIn: IndexRow[], q: string) => searchIndex(buildSearchIndex(rowsIn), q).map((r) => r.id);

    it('repeats the same order for the same query', () => {
      for (const q of ['ticket', 'a', 'catn', 'the', 'dun']) {
        expect(searchCatalog(q).map((r) => r.id)).toEqual(searchCatalog(q).map((r) => r.id));
      }
    });

    it('breaks ties by id whatever order the games were indexed in', () => {
      const expected = ['10', '20', '30', '40', '100'];
      expect(ids(ties, 'alpha')).toEqual(expected);
      expect(ids(ties.slice().reverse(), 'alpha')).toEqual(expected);
      expect(ids([ties[2], ties[0], ties[4], ties[3], ties[1]], 'alpha')).toEqual(expected);
    });

    it('gives the same order for shuffled input on the bundled games', () => {
      const all = getCatalogIndex().entries.map((e) => [Number(e.game.id), e.game.name, e.game.year, e.game.rank] as IndexRow);
      // Seeded shuffle, so a failure is reproducible.
      let seed = 12345;
      const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
      const shuffled = all.slice().sort(() => rand() - 0.5);
      const shuffledIndex = buildSearchIndex(shuffled);
      for (const q of ['catan', 'ticket to ride', 'a', 'dune', 'glomhaven', 'pandemic leg']) {
        expect(searchIndex(shuffledIndex, q).map((r) => r.id)).toEqual(searchCatalog(q).map((r) => r.id));
      }
    });

    it('orders exact, then prefix, then looser matches', () => {
      const order = { exact: 0, prefix: 1, words: 2, fuzzy: 3 };
      // Not "dune": its far better ranked "Dune: Imperium" ties with the exact "Dune" (see below).
      for (const q of ['catan', 'ticket to ride', 'pandemic', 'glomhaven']) {
        const kinds = searchCatalog(q, 60).map((r) => order[r.match]);
        expect(kinds).toEqual(kinds.slice().sort((a, b) => a - b));
      }
    });

    it('orders matches of the same kind by BGG rank', () => {
      for (const q of ['catan', 'ticket', 'pandemic', 'a']) {
        const results = searchCatalog(q, 60).filter((r) => r.match === 'exact' || r.match === 'prefix');
        for (const kind of ['exact', 'prefix'] as const) {
          const ranks = results.filter((r) => r.match === kind).map((r) => r.rank);
          expect(ranks).toEqual(ranks.slice().sort((a, b) => a - b));
        }
      }
    });

    it('never lists a game twice', () => {
      for (const q of ['a', 'the', 'ticket to ride', 'catn', 'x']) {
        const found = searchCatalog(q, 100).map((r) => r.id);
        expect(new Set(found).size).toBe(found.length);
      }
    });
  });

  describe('speed on the bundled index', () => {
    // 100 queries: names typed letter by letter, typos, numbers, other
    // scripts, junk and long input.
    const queries = (() => {
      const out: string[] = [];
      for (const name of ['Gloomhaven', 'Ticket to Ride', 'Brass: Birmingham', 'Wingspan', 'Terraforming Mars', 'Dune: Imperium']) {
        for (let n = 1; n <= name.length; n++) out.push(name.slice(0, n));
      }
      out.push('glomhavn', 'tikcet to ride', 'carcasone', 'wingspn', 'catann', 'the castles of burgandy');
      out.push('7 wonders', '1830', '2', '1', 'lotr', 'ttr', 'trex', 'brassbir', 'catan 🎲', '🎲', 'カタン', '卡坦岛', 'катан');
      out.push('???', '   ', 'zzzzzz', 'qxqxqx', 'a'.repeat(500), 'the the the the', 'of the', 'and', 'x y z', 'a b c d e f g h i j');
      return out;
    })();

    it('has about 100 queries', () => {
      expect(queries.length).toBeGreaterThanOrEqual(90);
    });

    it('answers all of them well inside a generous bound', () => {
      const idx = getCatalogIndex();
      for (const q of queries) searchIndex(idx, q); // warm up the JIT
      const timings = queries.map((q) => {
        const start = Date.now();
        searchIndex(idx, q, 40);
        return Date.now() - start;
      });
      const total = timings.reduce((a, b) => a + b, 0);
      // Typically ~10 ms per query in Node. This is for slow CI machines, and
      // is far above what a phone needs to type without lag (a phone CPU is
      // slower, so check the device checklist too).
      expect(total).toBeLessThan(5000);
      expect(Math.max(...timings)).toBeLessThan(300);
    });

    it('builds the full index in reasonable time', () => {
      const start = Date.now();
      const rowsAll = getCatalogIndex().entries.map((e) => e.game);
      buildSearchIndex(rowsAll);
      expect(Date.now() - start).toBeLessThan(3000);
    });
  });
});

describe('exact titles and base-of-the-title matches rank together', () => {
  const rows: IndexRow[] = [
    [24, 'Twilight Imperium', 1997, 6171],
    [233078, 'Twilight Imperium: Fourth Edition', 2017, 7],
    [12493, 'Twilight Imperium: Third Edition', 2005, 155],
    [2902, 'Twilight Imperium: Armada', 2001, 14477],
    [13, 'Catan', 1995, 622],
    [282853, 'Catan: Starfarers', 2019, 1761],
    [9209, 'Ticket to Ride', 2004, 264],
    [14996, 'Ticket to Ride: Europe', 2005, 181],
    [30549, 'Pandemic', 2008, 176],
    [161936, 'Pandemic Legacy: Season 1', 2015, 3],
  ];
  const index = buildSearchIndex(rows);
  const names = (q: string) => searchIndex(index, q).map((r) => r.name);

  it('puts the best ranked "Twilight Imperium" first, then the rest by rank', () => {
    expect(names('twilight imperium').slice(0, 4)).toEqual([
      'Twilight Imperium: Fourth Edition',
      'Twilight Imperium: Third Edition',
      'Twilight Imperium',
      'Twilight Imperium: Armada',
    ]);
  });

  it('keeps the match kinds as they are', () => {
    const kinds = Object.fromEntries(searchIndex(index, 'twilight imperium').map((r) => [r.name, r.match]));
    expect(kinds['Twilight Imperium']).toBe('exact');
    expect(kinds['Twilight Imperium: Fourth Edition']).toBe('prefix');
  });

  it('lets an exact title win when the longer one is only a little better ranked', () => {
    expect(names('ticket to ride')[0]).toBe('Ticket to Ride');
  });

  it('keeps "catan" and "pandemic" on the plain title', () => {
    expect(names('catan')[0]).toBe('Catan');
    // "Pandemic Legacy" is not "Pandemic: ...": its base is a different title.
    expect(names('pandemic')[0]).toBe('Pandemic');
  });

  it('only counts the text before a colon, and ignores a leading "the"', () => {
    expect(names('the twilight imperium')[0]).toBe('Twilight Imperium: Fourth Edition');
    expect(names('twilight imperium fourth')[0]).toBe('Twilight Imperium: Fourth Edition');
  });

  it('holds on the bundled catalog', () => {
    expect(searchCatalog('twilight imperium')[0].name).toBe('Twilight Imperium: Fourth Edition');
    expect(searchCatalog('catan')[0].name).toBe('Catan');
    expect(searchCatalog('pandemic')[0].name).toBe('Pandemic');
    expect(searchCatalog('ticket to ride')[0].name).toBe('Ticket to Ride');
    // A far better ranked "Dune: ..." leads the plain "Dune" (218); "Dune: War for Arrakis" (221) does not.
    const dune = searchCatalog('dune', 5).map((r) => r.name);
    expect(dune.slice(0, 3)).toEqual(['Dune: Imperium – Uprising', 'Dune: Imperium', 'Dune']);
  });

  it('leaves the other prefix matches in rank order', () => {
    const ranks = searchCatalog('catan', 8).slice(1).map((r) => r.rank);
    expect(ranks).toEqual(ranks.slice().sort((a, b) => a - b));
    expect(searchCatalog('catan', 3).map((r) => r.name)).toEqual(['Catan', 'Catan Card Game', 'Catan: Starfarers']);
  });
});

describe('searchGames (I10)', () => {
  const { searchGames } = require('@/services/search') as typeof import('@/services/search');
  const mk = (bggId: string, title: string) => ({ bggId, title });
  const list = [mk('1', 'Wingspan'), mk('2', 'Catan'), mk('3', 'Ticket to Ride'), mk('4', 'Wingspan: Oceania Expansion')];

  it('shows everything for a blank query', () => {
    expect(searchGames(list, '')).toHaveLength(4);
    expect(searchGames(list, '   ')).toHaveLength(4);
  });

  it('finds a title from a typo', () => {
    expect(searchGames(list, 'wingspn').map((g) => g.bggId)).toEqual(['1', '4']);
    expect(searchGames(list, 'catann').map((g) => g.bggId)).toEqual(['2']);
  });

  it('still finds a plain substring, as before', () => {
    expect(searchGames(list, 'et to').map((g) => g.bggId)).toEqual(['3']);
    expect(searchGames(list, 'OCEANIA').map((g) => g.bggId)).toEqual(['4']);
  });

  it('keeps the original order and finds nothing for nonsense', () => {
    expect(searchGames([...list].reverse(), 'wingspan').map((g) => g.bggId)).toEqual(['4', '1']);
    expect(searchGames(list, 'zzzzzz')).toEqual([]);
  });
});
