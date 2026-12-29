/** BGG double-encodes some names; none may reach the screen as "&#039;". */
import { searchGames } from '@/services/bggApi';
import { parseThings } from '@/services/xmlParser';

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

it('decodes entities in online search results', async () => {
  const xml = '<items><item id="1"><name type="primary" value="Tzolk&amp;#039;in"/></item><item id="2"><name value="Caf&#233; &eacute;"/></item></items>';
  global.fetch = jest.fn(async () => ({ status: 200, text: async () => xml })) as unknown as typeof fetch;
  expect((await searchGames('tz', { retries: 0 })).map((g) => g.name)).toEqual(["Tzolk'in", 'Café é']);
});

it('decodes entities in mechanic and base-game names', () => {
  const [thing] = parseThings(
    '<items><item id="1"><link type="boardgamemechanic" id="2" value="King&#039;s Move"/><link type="boardgameexpansion" id="3" value="Tzolk&amp;#039;in" inbound="true"/></item></items>'
  );
  expect(thing.links.map((l) => l.value)).toEqual(["King's Move", "Tzolk'in"]);
});
