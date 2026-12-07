# Roadmap thread TODO (branch claude/project-thread-oulsi9)

Based on PR #2 (claude/project-thread-2m5tjl), which is based on PR #1.

## Done
- Bundled search index (top 20k ranked BGG games, scripts/build-search-index.js, source: recommend.games mirror of BGG ranks dump)
- Fuzzy as-you-type search (services/search.ts) + Search tab
- Catalog game page (now merged into app/game/[id].tsx) with cached BGG details (7 days) and BoardGamePrices deals (cached 3 h)
- Search tab's online BGG fallback fails fast (8 s, no retries; searchGames options)
- Manual device checklist (docs/device-checklist.md)
- Search ranking: a title within a typo of the whole query ("catann" -> Catan) outranks longer titles that contain it
- Deals header shows the site name as text when BoardGamePrices' logo is an SVG (RN Image cannot draw it)
- Deals order: in stock, then stores in the user's destination country, then cheapest (a product guess, see docs/untested-on-phone.md)
- Deals prices with or without shipping: Settings > Deals > "Prices include shipping" (`dealPriceMode`, default with shipping). The big number and the cheapest-first order follow it; the other price is always shown underneath
- One game page for every game (app/game/[id].tsx): searched, collection, friend and custom games. Players, best/recommended counts, time, complexity and Deals for all BGG games; owned games add a "Your preferences" row (edit sheet), "Include in rolls" and a quiet remove/delete link. /catalog/<id> redirects to /game/<id>
- Deal rows lead with the store: "Store in <country>" (BoardGamePrices' API has no store names; a name is shown if they ever send one)
- Players card on the game page (components/PlayerCountCard.tsx): one chip per player count, filled = best, outlined = good, faded = not recommended, "Best 3–4" in the header; replaces the Players / Best with / Recommended chips
- Complexity sheet from the game page's Complexity chip (components/ComplexitySheet.tsx): BGG weight curve drawn with Views (no SVG module), this game marked, up to 5 of the player's games as dots, "Heavier than N of your M games. Closest on your shelf: …"
- Deals only from stores in the user's country by default: Settings > Deals > "Only stores in my country" (`dealsLocalOnly`, default on). The game page shows one small "Show N stores abroad" link to widen the list for that visit; with no local store it says "No stores in <country> have this game". Euro users count any euro-area store as local (a guess)

## Left
- **Rerun `scripts/build-weight-curve.js` before release** (`BGG_TOKEN=<token> node scripts/build-weight-curve.js`, ~5 min): data/weightCurve.json is a GUESS shape (`guess: true`) because this sandbox couldn't reach BGG
- Rebase onto David's real 1.1 code once it is committed (do NOT re-implement 1.1; a discarded draft is in project files roadmap-thread/phase0-reimpl-draft.bundle)
- Run docs/device-checklist.md on a device. What is only tested in Jest, and what to look for: [docs/untested-on-phone.md](docs/untested-on-phone.md). Includes: boardgameprices call, their logo, Intl region in Hermes
- `sitename` param is "Roll For Game"; David may want a URL
- "Add to collection" button on the game page
- Store names on deals: ask BoardGamePrices to add them to /api/info (owner decision; see docs/untested-on-phone.md)
- Decide whether the game page should stay a modal now that Search opens it too
- Settings "Powered by BGG" logo low contrast on dark background
- Phase 1: CI, delete proxy/
