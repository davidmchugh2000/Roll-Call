/** Review (E): cost of the list search on a big collection (2000 games from the bundled index). */
import { buildGameIndex, searchGames, getCatalogIndex } from '@/services/search';

it('search over 2000 owned games stays fast per keystroke', () => {
  const items = getCatalogIndex().entries.slice(0, 2000).map((e) => ({ bggId: e.game.id, title: e.game.name }));
  let t = Date.now();
  const index = buildGameIndex(items);
  const build = Date.now() - t;
  t = Date.now();
  for (const q of ['w', 'wi', 'win', 'wing', 'wings', 'wingsp', 'wingspa', 'wingspan', 'gloomhavn', 'tikcet to ride']) searchGames(items, q, index);
  const perKey = (Date.now() - t) / 10;
  t = Date.now();
  for (const q of ['w', 'wi', 'win', 'wing', 'wings']) searchGames(items, q); // Friends: index rebuilt each time
  const perKeyNoIndex = (Date.now() - t) / 5;
  console.log(`build ${build} ms, per keystroke ${perKey} ms, per keystroke without reused index ${perKeyNoIndex} ms`);
  expect(perKey).toBeLessThan(100);
});
