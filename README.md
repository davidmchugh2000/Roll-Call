# Roll For Game

A React Native app (iOS-first) that pulls your BoardGameGeek collection and randomly picks what to play tonight.

---

## Features

- **Random Roll** — filter your collection by player count, complexity, and play time, then pick a random game
- **Chip + slider filters** — complexity uses quick-tap label chips (Any / Light / Medium Light / Medium / Medium Heavy / Heavy); play time uses a drag slider; player count uses quick-tap chips
- **Per-game preferences** — set preferred player counts (multiselect), preferred play time, and a manual complexity weight per game; these override BGG data when filtering
- **BGG Poll Awareness** — uses community "Best / Recommended / Not Recommended" poll data per player count to exclude poorly-rated counts (configurable threshold)
- **Local-first** — collection is cached on-device and loads instantly; background sync keeps it fresh
- **Friends** — add a friend's BGG username to include their collection in your rolls; toggle per-friend and per-game
- **Collection management** — toggle games in/out of the roll pool, exclude games permanently (blacklist), restore excluded games from Settings
- **Expansion handling** — expansions are grouped under their base game and excluded from rolls by default
- **Manual game add** — search BGG and add any game not in your owned collection
- **BGG authentication** — logs in with your BGG credentials to access private collections and avoid API rate limiting

---

## Tech Stack

| Layer | Library |
|---|---|
| Framework | Expo (SDK 55) + React Native |
| Navigation | Expo Router (file-based) |
| Styling | NativeWind v4 (Tailwind CSS v3) |
| State | Zustand |
| Storage | AsyncStorage (cache + settings) |
| XML Parsing | fast-xml-parser |
| Language | TypeScript (strict) |

---

## Project Structure

```
rollforgame/
├── app/
│   ├── _layout.tsx          # Root layout: init, cache hydration, background sync
│   ├── (tabs)/
│   │   ├── _layout.tsx      # Tab bar configuration
│   │   ├── index.tsx        # Roll screen (filters + random pick)
│   │   ├── collection.tsx   # Collection list + game management
│   │   ├── friends.tsx      # Friends management + per-game toggles
│   │   └── settings.tsx     # BGG account, proxy URL, cache, excluded games
│   └── game/[id].tsx        # Game detail + preferences modal
├── proxy/
│   ├── worker.js            # Cloudflare Worker — proxies /thing requests through BGG WAF
│   └── wrangler.toml        # Worker deployment config (free tier)
├── services/
│   ├── bggApi.ts            # BGG XML API 2 fetch logic with auth, proxy routing, retry
│   ├── xmlParser.ts         # XML → typed TypeScript objects
│   └── cache.ts             # AsyncStorage read/write with timestamps
├── stores/
│   ├── collectionStore.ts   # Games, enabled states, blacklist, filter logic
│   ├── filterStore.ts       # Active roll filters (player count, complexity, time)
│   ├── friendsStore.ts      # Friend usernames + their collections
│   └── settingsStore.ts     # BGG credentials, proxy URL, thresholds
└── types/
    └── bgg.ts               # All shared TypeScript types
```

---

## Getting Started

### Prerequisites

- Node 18+ (recommend managing with [nvm](https://github.com/nvm-sh/nvm))
- For iOS: Xcode + `sudo xcodebuild -license accept`
- For Android: Android Studio + emulator

### Setup

```bash
cd rollforgame
npm install
npx expo run:ios   # or run:android
```

---

## BGG API Notes

Roll For Game uses the [BGG XML API 2](https://boardgamegeek.com/wiki/page/BGG_XML_API2).

**Authentication:** BGG requires a session login for reliable API access. The app logs in via `POST /login/api/v1` and stores the session cookie for all subsequent requests.

**Fetch flow:**
1. `GET /collection?username=X&own=1&stats=1` — may return `202` while BGG queues the request; retries up to 8 times with a 4-second delay
2. Batch `GET /thing?id=...&stats=1` — fetches extended details (complexity weight, player poll data, descriptions, expansion links) in groups of 20; routed through the Cloudflare Worker proxy when configured
3. Everything is cached in AsyncStorage; stale after 24 hours

**Rate limiting:** 500ms delay between batches.

**Cloudflare WAF bypass:** BGG's Cloudflare WAF blocks `/thing` requests from iOS's NSURLSession due to its TLS fingerprint. A Cloudflare Worker (see `proxy/`) proxies these requests server-side with a browser User-Agent. The worker runs on Cloudflare's free tier (100k requests/day, no credit card required). See [Proxy Setup](#proxy-setup) below.

---

## Roll Filters

| Filter | Detail |
|---|---|
| Player count | Chip selector (Any / 1–6+). Filters by `minPlayers ≤ count ≤ maxPlayers`, then checks BGG poll data. Games with ≥ threshold% "Not Recommended" votes are excluded (min 10 votes required). Per-game preferred player counts override the BGG range. |
| Complexity | Chip selector (Any / Light / Medium Light / Medium / Medium Heavy / Heavy). "Any" includes games with no known complexity. Specific labels exclude unknown-complexity games. Only effective when proxy is set up or a manual override is set per game. |
| Play time | Drag slider from 30m → Any (max playtime). Per-game preferred playtime overrides BGG data. |
| Friends | Toggle chips per friend to include/exclude their collection from the pool. |

---

## Proxy Setup

BGG's Cloudflare WAF blocks `/thing` API requests from native iOS apps. The fix is a one-time Cloudflare Worker deploy (free tier, no credit card):

```bash
cd rollforgame/proxy
npx wrangler login    # opens browser to authenticate with your free Cloudflare account
npx wrangler deploy   # prints your worker URL on success
```

After deploying, either:
- **For your own use:** paste the worker URL into Settings → BGG Proxy
- **For all app users:** set `PRODUCTION_PROXY_URL` in `services/bggApi.ts` and rebuild

Then force-sync your collection in Settings to populate complexity weights and player poll data.

---

## Known Limitations

- App icon is a placeholder — a proper icon will be added before release.
- Complexity filtering and player-count poll filtering require the Cloudflare Worker proxy to be deployed (see above). Without it, only games with a manual complexity override will be affected by the complexity filter.
