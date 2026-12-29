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
  /** How many people rated it on BGG (the sample behind bggRating). */
  bggRatingCount?: number;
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
  /** On the user's BGG wishlist (status wishlist="1"). */
  wishlist?: boolean;
  /** BGG wishlist priority, 1 (Must have) to 5 (Don't buy this); 0 when not on the wishlist. */
  wishlistpriority?: number;
  /** The owner's rating, "N/A" when unrated (collection stats=1). */
  rating?: string;
  /** BGG average rating (collection stats=1). */
  average?: string;
  /** BGG's overall board game rank (collection stats=1); missing when unranked. */
  rank?: number;
  /** How many people rated it on BGG (collection stats=1). */
  usersrated?: string;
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
  /** How many people rated it on BGG (stats=1): a measure of popularity. */
  usersrated?: string;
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


