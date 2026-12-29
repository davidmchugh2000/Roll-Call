/** A game page lists six mechanics, but similar games are compared on all of them. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fullMechanics, getCatalogDetails, toCatalogDetails } from '@/services/catalogDetails';
import { similarityScore } from '@/services/similar';
import { fetchThingDetails } from '@/services/bggApi';
import { game, thingItem } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/bggApi', () => ({ fetchThingDetails: jest.fn() }));

const fetchMock = fetchThingDetails as jest.Mock;
const names = Array.from({ length: 12 }, (_, i) => `Mechanic ${i + 1}`);
const thing = thingItem('5', { links: names.map((value, i) => ({ type: 'boardgamemechanic', id: String(i), value })) });

beforeEach(async () => {
  await AsyncStorage.clear();
  fetchMock.mockReset().mockResolvedValue([thing]);
});

it('scores an identical twelve-mechanic game 1, listing six', () => {
  const details = toCatalogDetails(thing);
  expect(details.mechanics).toEqual(names.slice(0, 6));
  const source = { id: '5', mechanisms: fullMechanics(details), weight: 0, minPlaytime: 0, maxPlaytime: 0 };
  expect(similarityScore(source, game('6', { mechanisms: names }))).toBe(1);
});

it("uses the collection's longer list when cached details were cut off", () => {
  const { allMechanics, ...old } = toCatalogDetails(thing);
  expect(fullMechanics(old, names)).toEqual(names);
  expect(fullMechanics(null, names)).toEqual(names);
});

it('fetches cut-off cached details again, once', async () => {
  const { allMechanics, ...old } = toCatalogDetails(thing);
  await AsyncStorage.setItem('@rfg/cache/bggThing/v1/5', JSON.stringify({ savedAt: Date.now(), value: old }));
  expect((await getCatalogDetails('5')).value.allMechanics).toEqual(names);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await getCatalogDetails('5');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
