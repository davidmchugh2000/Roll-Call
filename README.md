# Roll For Game

A React Native app (iOS-first) that pulls your BoardGameGeek collection and randomly picks what to play tonight.

---

## Features

- **Random Roll** — filter your collection by player count, complexity, and play time, then pick a random game
- **Slider filters** — complexity (Light → Any) and play time (30m → Any) use drag sliders; player count uses quick-tap chips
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
| Storage | AsyncStorage (cache) + expo-secure-store (credentials — TODO) |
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
│   │   └── settings.tsx     # BGG account, cache, excluded games
│   └── game/[id].tsx        # Game detail + preferences modal
├── services/
│   ├── bggApi.ts            # BGG XML API 2 fetch logic with auth + retry
│   ├── xmlParser.ts         # XML → typed TypeScript objects
│   └── cache.ts             # AsyncStorage read/write with timestamps
├── stores/
│   ├── collectionStore.ts   # Games, enabled states, blacklist, filter logic
│   ├── filterStore.ts       # Active roll filters (player count, complexity, time)
│   ├── friendsStore.ts      # Friend usernames + their collections
│   └── settingsStore.ts     # BGG credentials, thresholds, preferences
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
2. Batch `GET /thing?id=...&stats=1` — fetches extended details in groups of 20 (Cloudflare may block this endpoint; app falls back gracefully)
3. Everything is cached in AsyncStorage; stale after 24 hours

**Rate limiting:** 500ms delay between batches.

---

## Roll Filters

| Filter | Detail |
|---|---|
| Player count | Chip selector (Any / 1–6+). Filters by `minPlayers ≤ count ≤ maxPlayers`, then checks BGG poll data. Games with ≥ threshold% "Not Recommended" votes are excluded (min 10 votes required). Per-game preferred player counts override the BGG range. |
| Complexity | Drag slider from Light → Any. Only applies to games with weight data (BGG `averageweight` or manual override). |
| Play time | Drag slider from 30m → Any (max playtime). Per-game preferred playtime overrides BGG data. |
| Friends | Toggle chips per friend to include/exclude their collection from the pool. |

---

## Known Limitations

- **`averageWeight` unavailable** — BGG's `/thing` endpoint is blocked by Cloudflare WAF when called from a native iOS app. Complexity filtering only works for games where you've manually set a weight in the game detail screen.
- **BGG poll data unavailable** — same Cloudflare issue; "Not Recommended" threshold filter has no effect until resolved.
- App icon is a placeholder — a proper icon will be added before release.
