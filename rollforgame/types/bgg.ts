export type ComplexityLabel =
  | 'Light'
  | 'Medium Light'
  | 'Medium'
  | 'Medium Heavy'
  | 'Heavy';

export type GameSource = 'own' | 'friend' | 'custom';

export type PlayerPollEntry = {
  numPlayers: string;
  best: number;
  recommended: number;
  notRecommended: number;
};

export type GameEntry = {
  bggId: string;
  title: string;
  thumbnail: string;
  image: string;
  minPlayers: number;
  maxPlayers: number;
  minPlaytime: number;
  maxPlaytime: number;
  averageWeight: number;
  complexityLabel: ComplexityLabel;
  playerPollData: PlayerPollEntry[];
  yearPublished: number;
  description: string;
  isExpansion: boolean;
  parentGameId?: string;
  parentGameTitle?: string;
  expansionIds: string[];
  mechanisms?: string[];
  /** The collection owner's BGG rating (1-10), when they rated it. Friend games carry the friend's. */
  userRating?: number;
  /** BGG's average rating (1-10), when known. */
  bggRating?: number;
  enabled: boolean;
  source: GameSource;
  friendUsername?: string;
};

export type BGGCollectionItem = {
  objectid: string;
  subtype: string;
  name: string;
  yearpublished: string;
  thumbnail: string;
  image: string;
  minplayers: string;
  maxplayers: string;
  minplaytime: string;
  maxplaytime: string;
  averageweight: string;
  own: boolean;
  /** The owner's rating, "N/A" when unrated (collection stats=1). */
  rating?: string;
  /** BGG average rating (collection stats=1). */
  average?: string;
};

export type BGGThingItem = {
  id: string;
  type: string;
  thumbnail: string;
  image: string;
  name: string | string[];
  yearpublished: string;
  minplayers: string;
  maxplayers: string;
  minplaytime: string;
  maxplaytime: string;
  description: string;
  averageweight: string;
  /** BGG average rating, 1 to 10 (stats=1); missing when BGG has none. */
  average?: string;
  playerPollData: PlayerPollEntry[];
  links: BGGLink[];
};

export type BGGLink = {
  type: string;
  id: string;
  value: string;
  inbound?: boolean;
};

export type GamePref = {
  preferredPlayerCounts?: number[] | null;
  preferredPlayerCount?: number | null; // deprecated — migrated on read to preferredPlayerCounts
  preferredPlaytime?: number | null;
  manualWeight?: number | null;
};

export type CollectionFetchStatus = 'idle' | 'loading' | 'success' | 'error' | 'queued';

export type FilterState = {
  playerCount: number | null;
  complexityLabels: ComplexityLabel[];
  minTime: number;
  maxTime: number;
  notRecommendedThreshold: number;
  includeExpansions: boolean;
  includeFriendGames: boolean;
};
