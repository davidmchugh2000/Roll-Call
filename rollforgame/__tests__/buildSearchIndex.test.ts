// eslint-disable-next-line @typescript-eslint/no-var-requires
const { parseCsv, rankedGames, serialize } = require('../scripts/build-search-index.js');

const HEADER =
  'id,name,yearpublished,rank,bayesaverage,average,usersrated,is_expansion,abstracts_rank,cgs_rank,childrensgames_rank,familygames_rank,partygames_rank,strategygames_rank,thematic_rank,wargames_rank';

describe('parseCsv', () => {
  it('handles quoted fields, escaped quotes, commas and CRLF', () => {
    const rows = parseCsv('a,b\r\n"x, y","say ""hi"""\r\n3,\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['3', ''],
    ]);
  });

  it('keeps a last line with no newline', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('rankedGames', () => {
  const csv = [
    HEADER,
    '174430,Gloomhaven,2017,4,8.28,8.52,68097,0,,,,,,5,2,',
    '224517,"Brass: Birmingham",2018,1,8.38,8.55,61355,0,,,,,,1,,',
    '999,"Some Expansion",2020,0,0,0,10,1,,,,,,,,',
    '5432,"Chutes and Ladders",-200,31903,3.6,2.9,5403,0,,,,,,,,',
    '1234,"Unranked Game",,0,0,0,3,0,,,,,,,,',
    '42,"Ranked Expansion?",2020,7,0,0,3,1,,,,,,,,',
  ].join('\n');

  it('keeps ranked base games sorted by rank', () => {
    expect(rankedGames(csv, 100)).toEqual([
      [224517, 'Brass: Birmingham', 2018, 1],
      [174430, 'Gloomhaven', 2017, 4],
      [5432, 'Chutes and Ladders', -200, 31903],
    ]);
  });

  it('applies the limit after sorting', () => {
    expect(rankedGames(csv, 1)).toEqual([[224517, 'Brass: Birmingham', 2018, 1]]);
  });

  it('throws on a CSV without the expected columns', () => {
    expect(() => rankedGames('id,title\n1,x', 10)).toThrow(/name/);
  });
});

describe('serialize', () => {
  it('writes valid JSON with one game per line', () => {
    const games = [
      [1, 'A', 2000, 1],
      [2, 'B "quoted"', 0, 2],
    ];
    const out = serialize({ v: 1, count: 2 }, games);
    expect(JSON.parse(out)).toEqual({ v: 1, count: 2, games });
    expect(out.split('\n')).toHaveLength(5);
  });
});
