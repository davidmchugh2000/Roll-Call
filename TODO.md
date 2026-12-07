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
- Players card on the game page (components/PlayerCountCard.tsx, services/playerCounts.ts), the owner's pick "B, vote bars, revised": per count, yes votes grow up from a line (best solid, recommended outlined), not-recommended votes hang below it in the theme's danger red; best counts tinted and bold, not-recommended struck through, under 5 votes faded; "Players · 1–5" with "Best 3–4" ("4, 6 or 8") and a small legend; replaces the Players / Best with / Recommended chips. Catalog details now keep the raw poll votes (`playerPollData`); details cached before that fall back to the best/recommended lists
- Complexity sheet from the game page's Complexity chip (components/ComplexitySheet.tsx, services/complexityChart.ts): an "effort to learn" ramp, e^(0.55 × (weight − 1)) scaled to fit, drawn as thin View columns (no SVG module); Light / Medium / Heavy bands (quick teach / one rules read / an evening to learn, split at 2 and 3.5); this game in the accent color; up to 5 of the player's best-ranked games as dots on the ramp; "A small step up from Catan. Terraforming Mars is a much bigger climb." No BGG data needed (the weight curve JSON and its build script are gone)
- Deals only from stores in the user's country by default: Settings > Deals > "Only stores in my country" (`dealsLocalOnly`, default on). The game page shows one small "Show N stores abroad" link to widen the list for that visit; with no local store it says "No stores in <country> have this game". Euro users count any euro-area store as local (a guess)

## Left
- Owner to decide (from the mockup notes): do the revised vote bars read clearly enough; what "popular" means for the Complexity dots (best BGG rank now; most played or highest rated are the alternatives); is 5 dots enough or add an "all my games" view
- Check the Players card's red (theme `danger`) against Pop's orange-red primary on a phone, and the ramp's steepness (0.55) and band words with the owner (guesses, see docs/untested-on-phone.md)
- Rebase onto David's real 1.1 code once it is committed (do NOT re-implement 1.1; a discarded draft is in project files roadmap-thread/phase0-reimpl-draft.bundle)
- Run docs/device-checklist.md on a device. What is only tested in Jest, and what to look for: [docs/untested-on-phone.md](docs/untested-on-phone.md). Includes: boardgameprices call, their logo, Intl region in Hermes
- `sitename` param is "Roll For Game"; David may want a URL
- "Add to collection" button on the game page
- Store names on deals: ask BoardGamePrices to add them to /api/info (owner decision; see docs/untested-on-phone.md)
- Decide whether the game page should stay a modal now that Search opens it too
- Settings "Powered by BGG" logo low contrast on dark background
- Phase 1: CI, delete proxy/
