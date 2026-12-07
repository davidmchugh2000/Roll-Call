# Roadmap thread TODO (branch claude/project-thread-oulsi9)

Based on PR #2 (claude/project-thread-2m5tjl), which is based on PR #1.

## Done
- Bundled search index (top 20k ranked BGG games, scripts/build-search-index.js, source: recommend.games mirror of BGG ranks dump)
- Fuzzy as-you-type search (services/search.ts) + Search tab
- Catalog game page (app/catalog/[id].tsx) with cached BGG details (7 days) and BoardGamePrices deals (cached 3 h)
- Catalog page shows "In your collection" with a link to /game/[id] for owned games
- Search tab's online BGG fallback fails fast (8 s, no retries; searchGames options)
- Manual device checklist (docs/device-checklist.md)
- Search ranking: a title within a typo of the whole query ("catann" -> Catan) outranks longer titles that contain it
- Deals header shows the site name as text when BoardGamePrices' logo is an SVG (RN Image cannot draw it)
- Deals order: in stock, then stores in the user's destination country, then cheapest (a product guess, see docs/untested-on-phone.md)
- Deals prices with or without shipping: Settings > Deals > "Prices include shipping" (`dealPriceMode`, default with shipping). The big number and the cheapest-first order follow it; the other price is always shown underneath
- Deals only from stores in the user's country by default: Settings > Deals > "Only stores in my country" (`dealsLocalOnly`, default on). The catalog page shows one small "Show N stores abroad" link to widen the list for that visit; with no local store it says "No stores in <country> have this game". Euro users count any euro-area store as local (a guess)

## Left
- Rebase onto David's real 1.1 code once it is committed (do NOT re-implement 1.1; a discarded draft is in project files roadmap-thread/phase0-reimpl-draft.bundle)
- Run docs/device-checklist.md on a device. What is only tested in Jest, and what to look for: [docs/untested-on-phone.md](docs/untested-on-phone.md). Includes: boardgameprices call, their logo, Intl region in Hermes
- `sitename` param is "Roll For Game"; David may want a URL
- "Add to collection" button on the catalog page
- Settings "Powered by BGG" logo low contrast on dark background
- Phase 1: CI, delete proxy/

## Future ideas (not now)
- Game page chart of the game's BGG complexity against the player's other games, as a distribution curve (owner idea, Dec 7). Keep the app uncluttered.
