# Roll For Game

A React Native app (iOS-first) that pulls your BoardGameGeek collection and randomly picks what to play tonight.

![Powered by BGG](powered-by-bgg-min.png)

---

## Features

- **Random Roll**: filter your collection by player count, complexity, and play time, then pick a random game
- **Chip + slider filters**: player count and complexity use quick-tap chips; play time uses a two-handle range slider
- **Per-game preferences**: set preferred player counts, a preferred play time, and a manual complexity weight per game; these override BGG data when filtering
- **BGG poll awareness**: uses BGG's community "Best / Recommended / Not Recommended" poll per player count to skip poorly rated counts (threshold is adjustable in Settings)
- **Local-first**: your collection is cached on-device and loads instantly; it re-syncs in the background once the cache is more than 24 hours old
- **Friends**: add a friend's BGG username and mark them as playing on the Roll tab to roll from their collection too; switch their games on or off on the Friends tab
- **Collection management**: toggle games in or out of the roll pool, hide games you never want rolled, and bring hidden games back from Settings
- **Expansion handling**: expansions are grouped under their base game, and rolled only when the Expansions filter is on (player count extensions never are)
- **Manual game add**: search BGG and add any game that is not in your owned collection
- **Game search**: as-you-type, typo-tolerant search over the top 20,000 ranked BGG games, bundled in the app (works offline)
- **Deals**: each searched game's page shows the best current offers from [BoardGamePrices.com](https://boardgameprices.com) for your region, with a chip for each other edition (deluxe, anniversary...) that is sold

---

## Tech Stack

| Layer | Library |
|---|---|
| Framework | Expo SDK 54 + React Native 0.81 (React 19.1) |
| Navigation | Expo Router 6 (file-based) |
| Styling | NativeWind v4 (Tailwind CSS v3) |
| State | Zustand 5 |
| Storage | AsyncStorage (cache + settings) |
| XML parsing | fast-xml-parser |
| Tests | Jest + jest-expo |
| Language | TypeScript (strict) |

---

## Project Structure

```
rollforgame/
├── app/
│   ├── _layout.tsx          # Root layout: load settings + cache, background sync
│   ├── (tabs)/
│   │   ├── _layout.tsx      # Tab bar configuration
│   │   ├── search.tsx       # Search the bundled game index
│   │   ├── index.tsx        # Roll screen (filters + random pick)
│   │   ├── collection.tsx   # Collection list, expansions, manual add
│   │   ├── friends.tsx      # Friends + per-game toggles
│   │   └── settings.tsx     # BGG username, poll threshold, force sync, hidden games
│   ├── game/[id].tsx        # Any game: details, deals, per-game preferences
│   └── catalog/[id].tsx     # Old link to a searched game; redirects to game/[id]
├── components/              # Small shared UI pieces (deals list, result row, BGG attribution)
├── data/search-index.json   # Bundled search index (generated, see below)
├── scripts/                 # build-search-index.js, encode-bgg-token.js
├── services/
│   ├── bggApi.ts            # BGG XML API 2 calls (Bearer token, retry on 202 queue)
│   ├── search.ts            # Fuzzy search over the bundled index
│   ├── prices.ts            # BoardGamePrices.com client, region from locale
│   ├── catalogDetails.ts    # BGG details for any game, cached for a week
│   ├── deviceCache.ts       # Small AsyncStorage TTL cache for API responses
│   ├── rollFilter.ts        # Pure roll-filter logic (player count, complexity, time, poll)
│   ├── xmlParser.ts         # XML → typed objects, complexity labels
│   └── cache.ts             # AsyncStorage read/write with timestamps
├── stores/
│   ├── collectionStore.ts   # Games, enabled states, exclusions, game prefs
│   ├── filterStore.ts       # Active roll filters
│   ├── friendsStore.ts      # Friend usernames + their collections
│   └── settingsStore.ts     # BGG username, Not Recommended threshold
├── types/bgg.ts             # Shared TypeScript types
├── __tests__/               # Jest tests
├── proxy/                   # Optional Cloudflare Worker (not used by the app today)
├── secrets.example.ts       # Template for secrets.ts (BGG API token)
└── ios/                     # Native iOS project (generated, not in git; see Making a release)
```

---

## Getting Started

### Prerequisites

- Node 20+ (recommend managing with [nvm](https://github.com/nvm-sh/nvm))
- For iOS: Xcode + CocoaPods (`sudo xcodebuild -license accept`)
- For Android: Android Studio + an emulator
- A BGG XML API token (see below)

### BGG API token

BGG's XML API now requires a registered application and a Bearer token.

1. Register an application at [boardgamegeek.com/applications](https://boardgamegeek.com/applications) and create a token.
2. Generate `secrets.ts` from your token:

   ```bash
   cd rollforgame
   npm run encode-token
   ```

   Paste the token when asked (typing is hidden), or pipe it in (`pbpaste | npm run encode-token`). Don't pass it as an argument: npm prints the command line and your shell history keeps it, so the script refuses one. This writes `rollforgame/secrets.ts` (gitignored) with the token XOR-obfuscated, so it does not appear as plain text in the app bundle. It never prints the token. An old plain-text `secrets.ts` (`export const BGG_API_TOKEN = '...'`) still works but logs a warning in development.

**This is obfuscation, not security.** Roll For Game has no server (on purpose, to keep running costs at $0), so the token has to ship inside the app, and a determined person can still recover it. If it leaks or gets abused, revoke it and create a new one at [boardgamegeek.com/applications](https://boardgamegeek.com/applications), then ship a build with the new token. Builds up to 1.0 shipped the token as plain text, so rotate it before the next release.

### Run

```bash
cd rollforgame
npm install
npx expo run:ios   # or: npx expo run:android
```

Then enter your BGG username on the first screen (or later in **Settings**), or tap **No BGG account? Add games yourself**. There is no BGG login: the app reads public collection data with the API token.

### Test

```bash
cd rollforgame
npm test
```

The tests cover the roll filtering rules, the filter store, BGG response handling (retries, error bodies, empty results), the collection store (manual adds/removals, sync races), chunked storage, token obfuscation, search matching and speed, the deals client and the API caches. They don't need a `secrets.ts`.

GitHub runs the type check and all tests on every pull request (`.github/workflows/tests.yml`). A slower check, **Actions > Android > Run workflow**, builds an Android APK, taps through it on an emulator and keeps the APK and screenshots for 7 days. It uses a dummy BGG token, because anyone can download them.

---

## Making a release

On a Mac with Xcode, CocoaPods and `secrets.ts`, from `rollforgame/`:

1. For a new version, change `version` in `app.json` and `package.json`. Rebuild the [search index](#search-index).
2. Commit, push, and run `npm ci`.
3. If there is no `ios/` yet, or `app.json`, `plugins/`, `assets/` or the packages changed since it was made, close Xcode and run `scripts/testflight.sh --generate-ios`. An `ios/` that is already there is moved to `ios-copies/<date>` in the repo folder (ignored by git), so you can go back to it.
4. Run `scripts/testflight.sh <version> <build>`, for example `scripts/testflight.sh 1.1.0 7`. The build number must be higher than the last upload.

The script stops before building when the release checks (`npm run check-release`), the type check or a test fails, or when the code isn't committed and pushed. It prints the commit that goes into the build. Two options skip a stop on purpose: `--beta` for a build that only goes to TestFlight testers while a release check still fails, and `--allow-dirty` for code that isn't on GitHub. Sign-in for the upload is explained at the top of the script.

Everything the iOS project needs is in `app.json` and `plugins/`, so don't edit files in `ios/` by hand: generating it again would drop the change. When a package with a new privacy manifest is added, `__tests__/iosConfig.test.ts` says which entries `ios.privacyManifests` still needs.

---

## BGG API Notes

Roll For Game uses the [BGG XML API 2](https://boardgamegeek.com/wiki/page/BGG_XML_API2), calling `https://boardgamegeek.com/xmlapi2` directly with an `Authorization: Bearer <token>` header. No proxy is involved.

**Fetch flow:**
1. `GET /collection?username=X&own=1&excludesubtype=boardgameexpansion&stats=1` and `GET /collection?username=X&own=1&subtype=boardgameexpansion&stats=1` fetch base games and expansions; only owned items are kept. BGG may answer 202 / "request accepted" while it queues the collection; that, 429s, 5xx errors and network failures are retried with exponential backoff and jitter (about 2 s doubling to a 30 s cap, 7 retries); while nothing is saved yet, a sync gives up after about 12 s of failures in a row (waiting on a 202 or 429 does not count). BGG `<errors>` bodies and other 4xx responses fail immediately instead of being read as an empty collection.
2. `GET /thing?id=...&stats=1` in batches of 20 fetches complexity weight, player-count poll data, descriptions, and expansion links. Collection and `/thing` requests share one queue, about one a second.
3. Everything is cached in AsyncStorage (in chunks of 200 games, without descriptions, which the game page fetches) and treated as stale after 24 hours. A failed sync never replaces a saved collection with an empty one; if some `/thing` batches fail, the previous details are kept and the cache stays stale so the next launch retries. Hand-added and removed games are stored separately and applied on top of every sync. **Settings → Force Sync Collection** refreshes it on demand.

A `401` means the token is missing or wrong. An HTML response usually means Cloudflare blocked the request.

---

## Search Index

Search runs entirely on the device over `rollforgame/data/search-index.json`: the top 20,000 ranked BGG board games (no expansions) as `[bggId, name, year, rank]` rows. It is about 830 KB (360 KB gzipped). **Rebuild it before each release:**

```bash
cd rollforgame
npm run build-search-index                    # top 20,000 (default)
npm run build-search-index -- --limit 32000   # every ranked game, ~1.3 MB
npm run build-search-index -- --csv ~/Downloads/boardgames_ranks.csv
```

The data is BGG's own daily ranks dump (`boardgames_ranks.csv`). BGG only serves it to logged-in users at [boardgamegeek.com/data_dumps/bg_ranks](https://boardgamegeek.com/data_dumps/bg_ranks), so by default the script downloads the newest copy from the public [Recommend.Games mirror](https://gitlab.com/recommend.games/bgg-ranking-historicals) (`dumps/`, collected daily, unchanged). To use a dump you downloaded yourself, unzip it and pass `--csv`. No BGG token is needed. Behind an HTTPS proxy, run it with `NODE_USE_ENV_PROXY=1` (Node 22.21+).

Matching ignores case, accents and punctuation, treats a leading "The" as optional, matches word prefixes ("twi imp"), names typed without spaces ("trex") and initials ("lotr"), and tolerates typos (1 in words of 4+ letters, 2 in 7+). Results are ordered by match quality, then BGG rank. Unranked games and expansions aren't in the index; "Search all of BGG" falls back to the online BGG search for those.

BGG's terms: the data may not be used to train AI/ML models, and screens that show it carry the "Powered by BGG" logo.

---

## Deals (BoardGamePrices.com)

The game page (`app/game/[id].tsx`) lists the five best offers from BoardGamePrices.com's open API, called straight from the device (no key, no server):

```
GET https://boardgameprices.com/api/info?sitename=Roll%20For%20Game&eid=<BGG id>
    &currency=USD&destination=US&sort=STOCK&preferred_language=GB
```

- **Region** comes from the device locale: GB → GBP/GB, DK → DKK/DK, SE → SEK/SE, euro countries → EUR/DE, everything else → USD/US.
- **Which offers**: one BGG id returns several items (editions and languages). Offers for editions in the user's languages (English, plus German/Danish/Swedish where local) are kept when there are any; then in stock first, stores in your country before stores abroad, offers with known shipping first, then cheapest total (price incl. shipping and fees). A deluxe or other special edition is kept apart from the standard game and gets its own chip; editions with another BGG id are found by a title search (`/api/search`, matches cached 24 hours). Offers don't name the store, only its country.
- **Their terms**: cache at least an hour (the app caches 3 hours per game and region, up to 60 games), link back wherever prices are shown, send people through each offer's `link`, and show their `logo` and `sitename`.
- **Offline**: the last cached prices are shown with their age; with nothing cached there is a Retry button.

Game details on that page come from BGG `/thing` and are cached for a week (up to 100 games).

---

## Roll Filters

| Filter | Detail |
|---|---|
| Player count | Chips (Any / 1–6+). Keeps games where `minPlayers ≤ count ≤ maxPlayers`, then checks the BGG poll: if at least 10 people voted on that count and the "Not Recommended" share is at or above the threshold (default 40%, adjustable 20–60% in Settings), the game is dropped. Per-game preferred player counts replace both the range and the poll check. A line under the chips says how many games the poll left out, with "Bring back" to roll them too until the count changes or the app restarts. |
| Complexity | Chips for Light (< 2.0), Medium Light (< 2.5), Medium (< 3.1), Medium Heavy (< 3.8), Heavy. "Any" includes games with no known weight; picking specific labels excludes them. A per-game manual weight overrides BGG's weight. |
| Play time | Two-handle range slider (30m, 45m, 1h, 90m, 2h, 3h, 4h, 6h, Any). The top step "Any" (480) means no maximum; saved filters from before the 4h and 6h stops, where Any was 240, are migrated. Drops games whose max play time is under the minimum, or whose max play time is over the maximum (the min play time when BGG lists no max), so what is rolled can be finished in time; games with no listed time stay in. A per-game preferred play time overrides the BGG range. |
| Who's playing | A chip for you and each friend picks whose collections are rolled. Friend games use the same rules. |

Games that are switched off or hidden are never rolled; expansions only when the Expansions filter is on.

---

## Proxy (optional, unused)

`rollforgame/proxy/` holds a Cloudflare Worker from an earlier version, when BGG's WAF blocked native iOS requests to `/thing`. The app no longer uses it and has no proxy setting. It is kept in case direct calls get blocked again; see `proxy/README.md`.

---

## Known Limitations

- The BGG token ships inside the app binary (obfuscated, not encrypted; there is no server).
- The search index only changes when the app is rebuilt (rankings are as of the last `npm run build-search-index`).
