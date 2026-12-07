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

## Findings and suggestions
- Shared links use the custom scheme (rollforgame://game/13, rollforgame://friend/sam). Many apps (WhatsApp, Gmail, Slack) don't make custom schemes tappable, so the share text also carries the BGG link / plain username. Real tap-to-open needs universal links / app links on a domain (a static page is enough, no backend logic). services/share.ts, services/friendLink.ts
- Cold-start deep links had no screen under them, so the game page's "← Back" (router.back()) did nothing. Fixed with `unstable_settings.initialRouteName = '(tabs)'` in rollforgame/app/_layout.tsx; worth a device check (docs/device-checklist.md) for both links, cold and warm.
- (fixed) The root layout renders null until fonts, theme and saved data load, and expo-splash-screen is not used, so a slow start shows a blank screen after the native splash hides. rollforgame/app/_layout.tsx
- (fixed) Dead code: `toggleFriend`, `getAllFriendGames` and the saved per-friend `enabled` flag are unused since Who's playing replaced them. rollforgame/stores/friendsStore.ts
- (fixed) Store actions typed `=> void` are async (`removeFriend`, `toggleFriend`, `removeFriendGame`...), so a failed AsyncStorage write becomes an unhandled rejection no caller can see. rollforgame/stores/friendsStore.ts
- (fixed) `loadFriends` does `JSON.parse` on the saved list with no try; a corrupt value leaves Friends empty, and the next add overwrites the old list. rollforgame/stores/friendsStore.ts
- (fixed) Several text buttons have no `accessibilityRole` (Search's "Search all of BGG", both Retry links and the ✕ clear; the game page's "← Back" pill, also under 44 pt tall). rollforgame/app/(tabs)/search.tsx, rollforgame/app/game/[id].tsx
- The Roll screen file is ~800 lines (filters, mechanism modal, result card, Roll 3 wiring). Moving ResultCard and the mechanism modal into components/ would make it easier to change. rollforgame/app/(tabs)/index.tsx
- Friend-link usernames are checked against a guess at BGG's rules (letters, digits, space, _ - ., up to 50). If BGG allows other characters, such links are refused as "doesn't work". rollforgame/services/friendLink.ts
- Roll 3 shares the Roll session, so the three it draws count as seen and "Seen everything, starting over" comes sooner. Intended (no repeats), but worth a look on a small collection. rollforgame/services/vote.ts
- Roll 3 tie rule: a hearts tie goes to the game with fewer vetoes before chance decides (the spec only said "random"). Easy to drop in tallyVotes if unwanted. rollforgame/services/vote.ts
- Search "Owned" counts any game in your collection, including expansions, disabled games and hand-added ones; friends' badges skip games you removed from their list. rollforgame/services/recentSearches.ts
- Idea: "Roll 3 and vote" could pre-fill each friend's turn with a hint ("sam owns this") or skip a friend who doesn't own any of the three; and the winner could become a "We played this" entry once B3 lands.
- Play log Undo bar sits `bottom: 16` over the screen. On the game page the SafeAreaView only pads the top edge, so on iPhones with a home indicator it may sit close to it; worth a device check. rollforgame/components/PlayUndoBar.tsx
- "We played this" on the Roll card turns into "Played today ✓" once the game has a play dated today, so a second play the same day can only be logged from the game page ("Log a play"). Deliberate guard against double taps; easy to relax. rollforgame/app/(tabs)/index.tsx
- "Log a play" is on every game page, including searched games you don't own (played at a friend's). Those plays only show on that page; nothing else uses them yet. Plays of a deleted custom game stay in the log (tiny, capped at 500 games).
- Favor top rated needs the new userRating / bggRating fields, which only arrive with the next collection sync (the cache is refreshed after 24 h, or with Settings › Force sync). Until then every game counts as a 7, so the style acts like Pure random. A one-time sync after upgrading would fix that. rollforgame/services/bggApi.ts
- Friend games now carry the friend's own BGG rating (userRating) but roll styles ignore it (spec: your rating, else the BGG average). It could power a later "Favor what the group likes". rollforgame/services/rollStyle.ts
- Roll style weights are guesses: unplayed 1 (today) to ~9 (never), top rated doubling per rating point from 7, not rolled lately 0.1 for the newest of the last 30 rolls. No game is ever ruled out (min weight 0.01). Tune after use. rollforgame/services/rollStyle.ts
- The roll history (for "Favor not rolled lately") records every roll result and chosen Roll 3 winner, whatever the style, so switching to it works at once. Roll 3's other two candidates are not recorded.
- Price memory follows the top deal, which bestDeals ranks in-stock and home-store first, not purely cheapest; an out-of-stock top deal is not recorded. The "≥ $1" rule is in the currency's own units, so in DKK/SEK the 3% rule is what decides. The observation time is when the prices were fetched (the 3 h cache's savedAt), not when the page was opened. rollforgame/services/priceMemory.ts
- Price memory is kept per game for each (currency, destination, with/without shipping, home stores only/all) combination, up to 6 per game and 300 games (least recently looked at drop first); "Show stores abroad" counts as the all-stores variant. That is the base B5 (wishlist price watch) needs.
- (fixed) `loadSettings` does `JSON.parse` with no try (like `loadFriends`): a corrupt @rfg/settings value is caught by the root layout, so the app starts with default settings, and the next settings change overwrites what was saved. rollforgame/stores/settingsStore.ts
- Idea: a read-only BGG /plays import to seed the play log (one call per page of 100 plays), so "Not played lately" and Favor unplayed are useful from day one instead of after weeks of tapping.
- Idea: a quiet "Last played 3 months ago" on the Roll result card, from the play log, would make "Favor unplayed" visible without new controls.
- (fixed) fast-xml-parser's default `parseTagValue: true` turned element text that looks like a number into a number: a game titled "007" was read as 7 and "1e5" as 100000 (checked against the installed parser). Now off; numbers are parsed where they're used. rollforgame/services/xmlParser.ts
- (fixed) `searchGames` loaded fast-xml-parser with a dynamic `import()`, which saved nothing (xmlParser.ts imports it statically) and couldn't run under Jest. Now a static import. rollforgame/services/bggApi.ts
- (fixed) `collectionStore.getFilteredGames` was unused (Roll builds its pool with rollPool). Removed with filterStore's `includeFriendGames`.
- BGG requests (collection, expansions, /thing for syncs, friends and game pages) now share one queue, about one start per second, one at a time. The online search is deliberately outside it so typing never waits behind a sync, so quick "Search all of BGG" taps for different words aren't throttled. A first sync of 300 games is ~17 requests, so about 17 s at best. rollforgame/services/bggApi.ts
- Collection calls now ask for `own=1` (the app only ever kept owned games). A later wishlist import (B5) needs its own `wishlist=1` call.
- Unreadable saved data is kept once under `<key>.corrupt` and never cleaned up or shown. A "Delete all my data" (compliance list) should remove these too; a quiet Settings line ("Some saved data couldn't be read") would help support. Saved collections are re-downloadable, so they get no copy: the timestamp is cleared and the next sync fetches them again. rollforgame/services/safeStorage.ts
- Pull to refresh replaced the Collection header's "Refresh". Screen reader users can still sync from Settings › Force sync, from "Sync now" on an empty Collection and per friend on Friends; worth a TalkBack/VoiceOver check that the pull gesture is reachable. rollforgame/app/(tabs)/collection.tsx
- expo-splash-screen isn't installed (not even through expo), and adding it changes native config, so startup shows a themed loading view (app name and spinner) after the native splash. At the next native build, adding it and holding the splash until data loads would make the start seamless. rollforgame/components/StartupView.tsx
- The new Settings threshold slider saves settings on every 5% step while dragging (as SimpleSlider did). Harmless (a tiny write), but saving on release would be tidier. rollforgame/components/StepSlider.tsx
- Idea: the play time labels (now 12 pt) are 8 across; on a 320 pt-wide phone they are tight. A quick device check, or showing only the selected ends, would settle it. rollforgame/components/TimeRangeSlider.tsx
