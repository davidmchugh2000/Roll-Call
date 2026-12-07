import type { BGGCollectionItem, BGGThingItem, GameEntry } from '@/types/bgg';

export function colItem(id: string, over: Partial<BGGCollectionItem> = {}): BGGCollectionItem {
  return {
    objectid: id,
    subtype: 'boardgame',
    name: `Game ${id}`,
    yearpublished: '2020',
    thumbnail: `//thumb/${id}`,
    image: `//img/${id}`,
    minplayers: '2',
    maxplayers: '4',
    minplaytime: '30',
    maxplaytime: '60',
    averageweight: '0',
    own: true,
    ...over,
  };
}

export function thingItem(id: string, over: Partial<BGGThingItem> = {}): BGGThingItem {
  return {
    id,
    type: 'boardgame',
    thumbnail: '',
    image: '',
    name: `Game ${id}`,
    yearpublished: '2020',
    minplayers: '2',
    maxplayers: '4',
    minplaytime: '30',
    maxplaytime: '60',
    description: `About game ${id}`,
    averageweight: '2.7',
    playerPollData: [{ numPlayers: '3', best: 10, recommended: 5, notRecommended: 1 }],
    links: [],
    ...over,
  };
}

export function game(id: string, over: Partial<GameEntry> = {}): GameEntry {
  return {
    bggId: id,
    title: `Game ${id}`,
    thumbnail: '',
    image: '',
    minPlayers: 2,
    maxPlayers: 4,
    minPlaytime: 30,
    maxPlaytime: 60,
    averageWeight: 2.7,
    complexityLabel: 'Medium',
    playerPollData: [],
    yearPublished: 2020,
    description: '',
    isExpansion: false,
    expansionIds: [],
    enabled: true,
    source: 'own',
    ...over,
  };
}
