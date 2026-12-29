# Untested on a phone

Everything in the search and deals feature has been tested in Jest (Node, mocked `fetch` and AsyncStorage) and, for the React parts, with `react-test-renderer`. None of it has run on a real phone yet, and the sandbox that wrote it could not reach boardgameprices.com (proxy 403), so no response was checked against the live API in this session.

**Fact** means checked by a test or in code. **Guess** means nobody has confirmed it. Run `docs/device-checklist.md` for the full manual pass; this file says what is most likely to be wrong.

## BoardGamePrices (services/prices.ts)

| Item | Status | What to look for |
| --- | --- | --- |
| Response shape (`items[].prices[]`, `price`, `product`, `shipping`, `shipping_known`, `stock`, `country`, `versions.lang`, `external_id`, `logo`, `sitename`) | Unconfirmed. The code comments and the test fixture say it was seen in live responses (Dec 2026), but this session could not reach the API to check, so treat it as inferred from their docs until a phone (or a laptop) confirms it. The fixture is hand-trimmed. | Open a game with known offers. If Deals shows "No deals found" or the "didn't give us usable prices" error for a popular game (Catan, 13), the shape differs. Log `await (await fetch(priceUrl(['13'], deviceRegion()))).text()` once and compare with `__tests__/helpers/pricesFixture.ts`. |
| Deal ordering: in stock first, then stores in the user's destination country, then cheapest total (`bestDeals`) | Product guess. A US user saw a GB store first ("$38.42 incl. $24.59 shipping") because it was the cheapest total. Home stores now win even when they cost more, on the theory that customs, returns and delivery time make foreign stores worse. For euro countries the destination is DE, so a French user sees German stores first and other EU stores as foreign. | Is the first deal the one David would buy? Is a much cheaper foreign store buried at the bottom of five? Consider showing one foreign deal separately. |
| Shipping setting ("Prices include shipping", `dealPriceMode`) | Fact in Jest for the numbers, the sort and the saved value; the switch itself is a plain React Native `Switch` and was not tried. Guess: the default is "with shipping". Deals with unknown shipping rank after those with known shipping (same stock and home/abroad group) in both modes, then by product price, since their real cost is unknown. The breakdown line (`product + shipping`) ignores any `fee`, so it may not add up to the total on stores that charge one. | The switch looks right in Settings and keeps its position after a restart. Flipping it reorders the deals as expected. Does "$38.42" with "$13.83 + $24.59 shipping" match what the store charges? |
| "Only stores in my country" (`dealsLocalOnly`, default on) | Fact in Jest for the filter, the saved value, the "Show N stores abroad" link and the empty state; the switch itself was not tried. Guesses: on by default (the owner asked that users can filter out non-local stores, not that it be the default); a US user's local stores are those whose `country` is US; for euro users (destination DE) every euro-area store counts as local, because we do not know which euro country they live in, so a French user also sees German and Dutch stores; non-euro EU stores (PL, CZ, ...) count as abroad; a store with no `country` counts as abroad. The link counts offers from stores abroad in the user's languages, not the number the widened list will show (it shows at most 5). The widened view resets when the page is reopened. | Settings > Deals has the switch, on by default, and it keeps its position after a restart. A US phone shows only US stores plus a small grey "Show N stores abroad" under them, which adds the foreign ones for that visit. A game only sold abroad says "No stores in the US have this game". On a euro phone, is "Europe" the right wording, and are German stores acceptable as "local"? |
| `shipping_known` and `shipping: 0` | Guess. 0 with `shipping_known: false` is treated as unknown ("+ shipping"), and a missing flag with 0 is also unknown. | An offer saying "Free shipping" that is not free at the store, or lots of "+ shipping" on offers that do show a shipping cost on their site. |
| `sitename` param is "Roll For Game" | Guess. They ask for "a URL to your site"; a name may be fine or may be ignored. | Whether the response `sitename`/`logo` change with it. Ask David whether to send a URL. |
| Logo URL (`logo` field, light background) | Guess. Shown on a light chip. An SVG logo (path ending `.svg`) is not drawn because React Native's `Image` cannot render SVG and does not report an error; the site name shows as text instead. PNG and JPG use `Image`, with the text if loading fails. | The logo renders on the Deals header, not just the name. |
| `destination=DE` for every euro country other than DK/SE/GB, `preferred_language` first language | Guess. Chosen for simplicity. | In France/Italy/Spain the message says "Europe", offers ship to Germany's price list; check that the prices look sensible. |
| Allowed `destination`/`currency` values (US, GB, DE, DK, SE and USD, GBP, EUR, DKK, SEK) | From their docs, not tried for each. | Try a phone set to each region (see Intl below). |
| Stock codes `Y`, `N`, `P`, `?` | From their docs. Anything else shows "Stock unknown". | Many "Stock unknown" rows would mean other codes are used. |
| Request limit | Unknown. We call once per game per 3 h and cache. | Any HTTP 429 or errors after browsing many games (they show the "didn't give us usable prices" message). |
| Their terms (cache at least an hour, link back, show logo and name) | Fact in code (3 h; 1 h for empty results). Whether the terms are met is a reading of their page. | Re-read their terms before release. |

## Store names on deals

**Fact (Dec 2026): BoardGamePrices' API does not give store names.** Their API page (https://boardgameprices.com/api/plugin) says "Store names are not included" and that users must be sent through BoardGamePrices.com. Checked this session through a fetch tool (the sandbox's own HTTP is blocked): live `/api/info` offers have exactly `link, price, product, shipping, discount, fee, stock, shipping_known, country`; extra params (`stores=1`, `storename=1`, `include=store`, `verbose=1`) change nothing; `/api/search` returns only `bestprice` per item; `/api/stores` does not exist; the offer `link` is `/item/go?source=A&storeitemid=<listing id>`, where `storeitemid` is a per-listing id (not a store id) and `source=A` is the same on every offer. Their website's item pages do show store names (e.g. Game Nerdz, Board Haven Games for Catan), but that is HTML, and we don't scrape it.

So each deal row says "Store in <country>" with the flag, and the footer says "BoardGamePrices.com names the store when you tap a price". If they add a name field, `parseOffer` already reads `store`, `storename`, `store_name`, `shop`, `shopname`, `shop_name` or `seller` (a string, or an object with `name`) and shows it instead, cached with the prices. **Owner decision:** ask BoardGamePrices (contact form at boardgameprices.com/about/contact) to add store names to `/api/info`, or accept the country label.

## Editions in Deals (services/editions.ts, services/editionNames.ts)

The item names, labels and BGG ids in the tests are from live answers (Dec 2026); the app's own requests were only run against mocked ones.

| Item | Status | What to look for |
| --- | --- | --- |
| Edition words (deluxe, collector's, special, limited, 20th anniversary, essential, big box, complete collection...), and printing words that are not editions (years, 2nd edition, revised, retail, languages, countries) | Guess, from names seen on BoardGamePrices. After the game's name only such words, or BoardGamePrices' own label, may follow, so add-ons ("Upgrade Pack", organizers) are refused in tests with real names. Editions named otherwise, or only in another language, are missed. Numbered editions with their own BGG id (Twilight Imperium: Fourth Edition) are games of their own and don't lead to each other. | Chips on Brass: Birmingham (Deluxe), Everdell (Essential, Collector's, Complete Collection), The Castles of Burgundy (Special, Limited). Any chip that opens an add-on or another game? A deluxe edition you know of that has no chip? |
| Searching "<game> edition" (`/api/search`) and only its first page (20 results) | Guess: it put the real editions on page 1 for the games tried. The game's **title** is sent for this; before, only BGG ids were. The privacy policy has to mention it. | A game with very many add-ons may miss an edition. HTTP 429 or slower prices after browsing many games: this adds up to two requests per game (matches kept 24 h, prices 3 h). |
| Standard first, then by price, with editions found by the later search at the end so no chip moves; the page of an edition starts on that edition | Guess. An unlabelled item counts as standard. With several labelled editions and no standard one, the first chip is "All". On an edition's page "Standard" shows only when exactly one BGG game has the plain name, so not on The Castles of Burgundy: Special Edition (the 2011 and 2019 games share it). | Is the first chip the one you would expect? Is a missing "Standard" on an edition's page a loss? |
| A deluxe copy no longer counts in the normal deals, collection worth and the wishlist while the standard game has any offer, even one that is out of stock or abroad | Fact in Jest. Worth and wishlist prices saved before the update stay up to 24 h. | A game whose standard edition is sold out now shows those offers first, with the deluxe behind its chip. |
| The chips come after the deals and push them down once | Fact: the same rows stay. Guess that the small jump is fine (none from cache in practice). | Open a game for the first time and watch Deals. Chips wrap, the picked one is clear in every theme, and each is easy to tap. |
| An edition whose best offer is out of stock says "sold out" instead of a price | Fact in Jest. Picking it still lists the sold-out offers. | Such a chip is clear, and comes after the ones with a price. |
| "Use $176 as your price" (rounded as on the chip) | Fact in Jest: nothing is saved before Save. Not offered for a sold-out edition, or for the standard game on an edition's page. | The dialog opens with the amount selected. |

## One game page (app/game/[id].tsx)

| Item | Status | What to look for |
| --- | --- | --- |
| Every game opens `/game/<id>`; `/catalog/<id>` redirects there | Fact in Jest (mocked router); the real redirect is a guess. It is a pushed screen (it was a modal sheet), so iOS swipe from the left edge goes back; that swipe is untested on a phone. | Opening a game from Search, Collection, a roll result and Friends all look the same. The base-game link inside an expansion pushes another page, and each swipe goes back one page. |
| Collection games now fetch BGG details too (cached 7 days, 100 games) | Guess that the extra BGG calls are fine. The page shows the saved collection data at once and replaces it with BGG's when it arrives. | Opening many collection games in a row doesn't get BGG errors; the numbers don't visibly jump. |
| Players card (components/PlayerCountCard.tsx, services/playerCounts.ts): vote bars, the owner's pick ("B, revised") | Fact in Jest (Wingspan, Codenames gappy best 4/6/8, too few votes, not-recommended strike-through, fallback from lists, custom game). Drawn with plain Views. Best is a darker and good a lighter shade of the theme's primary (voteBarColors), and a small segment is drawn at least 5 pt tall (MIN_SEGMENT). Guesses: **the red is the theme's `danger` token** (Midnight #F87171 is the mockup's red; in Pop it sits close to the orange-red primary, told apart only by hanging below the line); **all bars share one scale** (the busiest count's yes votes fill the 36 pt above the line unless a big no vote would overflow the 26 pt below it; the mockup scaled each count to its own total); a tie between yes and no is struck through (the mockup's rule); counts outside the box (BGG's "8+") show only when voters call them best or good; a range over 10 counts is cut to 9 columns plus one "N+" column drawn as its most liked count; a poll where no count reaches 5 votes is treated as no poll; details cached before the raw poll was kept draw best as a full bar in the dark shade and good as a full bar in the light shade until they are refetched (7 days). The header leaves out the mockup's vote count. One accessibility element with a spoken summary. | Do the bars match BGG's poll page? Are thin (1 pt) bars and the faded columns (opacity 0.45) visible in light themes? Do 10 columns fit an iPhone SE card? Does VoiceOver read the card sensibly? |
| Complexity sheet (components/ComplexitySheet.tsx, services/complexityChart.ts): "effort to learn" ramp | Fact in Jest for the formula (monotonic, steeper at high weight), the bands at their boundaries, the sentence cases, the dot choice and the label overlap rule. Drawn as vector paths with react-native-svg (a tinted area under an anti-aliased 2.5 pt curve, dashed band lines). Guesses: **steepness k = 1.0** (STEEPNESS; ramp = (e^(k(w−1)) − 1) / (e^(4k) − 1), so it passes its average slope at weight 3.6; 2 to 3 climbs ~0.09 of the ramp and 4 to 5 ~0.64; Catan 2.3 sits at ~0.05, Terraforming Mars 3.2 at ~0.15, Gloomhaven 3.9 at ~0.32) with a drawing-only lift of 5% of the chart height so light games and their dots clear the axis (VISUAL_LIFT; sentences use the true ramp); **the band words** (quick teach / one rules read / an evening to learn, split at 2 and 3.5; a boundary weight goes to the heavier band); **the sentence wording**: steps are measured up the ramp (share of its whole height): under 0.01 "about the same", under 0.12 "a small step", else big; the heavier game is "a much bigger climb" when its climb is at least 1.6 times the step up from the lighter one (and, if small, at least 0.05), "another big climb" or "a bigger climb" otherwise. Neighbours come from the whole shelf, dots from the 5 best-ranked shelf games in the bundled index (unranked last), skipping any whose dot would sit within 1.5 dots of another or of this game's marker; a weight set in preferences is used and labelled "your rating"; label widths are estimated (6.2 pt per character), so a label may be dropped too eagerly or touch a neighbour. | Does the curve now feel steep from about 3.6? Do the light games' dots and labels stay readable near the floor (a label may be dropped for the crowded ones)? Does the curve look smooth on a phone? Do labels line up with their dots on a narrow phone (iPhone SE) and a wide one? Does the sentence feel right for your own shelf? |
| Preferences moved behind an "Edit" sheet; Save closes the sheet | Fact in Jest for saving. Guess: "Any"/"BGG's" are the labels for no preference. | The sheet opens, saves and cancels; the Collection list's ★ line updates. |
| Custom-game delete | New on this page (the store action existed but no screen used it). Fact in Jest. | Delete asks first, then the game is gone from Collection. |
| Friend games show no preferences | Product guess: preferences are for games in your collection. Before, friend games had the preferences editor. | Does anyone miss setting preferences on a friend's game? |

## Roll something similar (game page)

| Item | Status | What to look for |
| --- | --- | --- |
| Scoring (services/similar.ts) | Fact in Jest for the maths, exclusions, top-5 random bounds and empty cases. Guesses: **the mix** (mechanics Jaccard 0.6, weight 0.25, play time 0.15; parts the source game has no data for are left out and the rest scaled up; a candidate missing data scores 0 on that part; time alone never counts); **nothing alike** at a weight gap of 1.5 or a 4x play time ratio; **"similar" cut-off 0.4**; random among the **top 5**, weighted by score squared; reason line says "similar weight" within 0.5 and "similar length" within 1.5x, and names at most two shared mechanics ("and N more"). BGG categories are not used: collection games don't keep them. | Do picks feel like the game? Too few results (lower the 0.4 cut-off) or odd ones (raise it)? Is the reason line clear? |
| Pool | Fact in Jest: the Roll pool (hooks/useRollPool.ts, shared with Roll), so your enabled games plus picked friends' games, with every Roll filter. The game itself, its base, its expansions and other expansions of its base are left out. | Is it surprising that filters set on Roll (like 6 players) narrow the similar pick on a game page? "Clear filters" resets Who's playing too. |
| No repeats | Only within the game page while it is open: Roll's "no repeats" and "Not this one" live in the Roll screen, not a store, so the similar pick does not see them. | A game passed on in Roll can come up as similar. |
| Mechanics source | Fact in code: the page's BGG details when loaded, else the saved collection's mechanisms. The player's own weight (preferences) is used for both sides. | n/a |

## Settings: privacy policy and Delete all my data

| Item | Status | What to look for |
| --- | --- | --- |
| Privacy policy URL | **Not set** (`PRIVACY_POLICY_URL = null` in services/links.ts). Settings shows "Privacy policy (coming soon)", not tappable, and `npm run check-release` fails until it is set to the real hosted policy (https). Release blocker for App Store review. | Once set, the link opens the browser. |
| Which keys are deleted | Fact in Jest: every key the app writes starts with `@rfg/` (a test writes through every writer and checks), and Delete removes all of them and only them. If `getAllKeys` fails it calls `AsyncStorage.clear()` instead. | After Delete and a restart, nothing old comes back. |
| Order of reset and removal | Guess that it is safe on a phone: stores reset first (filters and theme write their defaults back through zustand persist), then the keys are removed, then the filter and theme keys are removed again. Relies on AsyncStorage running writes in order (it does on iOS's serial queue). | After Delete and a restart, Roll filters and theme are at defaults (they would be anyway). |
| A sync running during Delete | Fact in Jest: Delete starts a new "data epoch" (services/dataEpoch.ts); a collection or friend sync, a cache load, a game-page fetch, the play log, roll history and price memory loads that started before it drop their results instead of saving them. Guess: a write already half done at that instant (e.g. the middle of saving a big collection's chunks) could still leave a key behind; very unlikely. | Start Save & Sync, Delete at once, wait a minute: still first-run, nothing comes back. |
| Where Delete lands | `router.replace('/')`, the Roll tab, which shows first-run setup with no username. Guess that it works from the Settings tab on a device. | You end on Roll's username field, not on a blank Settings. |

## Plays from BGG (services/bggPlays.ts, stores/bggPlaysStore.ts)
| What | Fact or guess | Check |
|---|---|---|
| BGG's answer to /plays | **Guess, from its documentation: a real answer was never seen.** Newest plays first, 100 a page, `total` on the first tag, day-only dates, `0000-00-00` for no date. `subtype` is not sent, so BGG's default decides whether expansion plays are in it. Anything without a `<plays>` tag is a failure, never "no plays". | With a username that has plays: do counts and dates on a few game pages match BGG? One with over 100 plays, an expansion, a play without a date? |
| One play in both places | Fact in Jest: for each game and day the larger count is taken, not the sum. A play logged after midnight in the app but for the evening before on BGG counts twice. | Log the same play in both; the count goes up once. |
| Choices | Guesses: on by default; unfinished ("incomplete") plays don't count, "no win stats" ones do; the last 30 days are read again each day, everything once a month or on a forced sync (at most once a day); at most 10,000 plays. | Delete a play on BGG, then Force sync: it is gone from the count. |

## Backup and restore (services/backup.ts, stores/backup.ts, services/backupFile.ts)

| Item | Status | What to look for |
| --- | --- | --- |
| iCloud Backup | Fact in the code of the AsyncStorage version installed: it keeps its folder out of the phone's backup unless Info.plist has `RCTAsyncStorageExcludeFromBackup` = NO, and it applies that at each start, so phones that already have the app change too. `app.json` sets it. **A Mac that already has an `ios/` folder (it is not in git) needs `npx expo prebuild --platform ios`, or the same key added by hand to `ios/RollForGame/Info.plist` as a Boolean, NO.** | After a build: back up the iPhone, restore to another (or erase and restore), and the plays are there. |
| Google backup | Fact: `android:allowBackup` is on in the generated project. Android backs up at most 25 MB per app, and stops when there is more; the app may hold up to 50 MB (withAndroidStorageLimit), though a normal phone is far below that. | Same check on Android. |
| Share sheet and file picker | Three new native modules, so a new build (and `pod install`) is needed. Fact in Jest with stand-ins only. Android doesn't say whether the file was sent anywhere, so "Last copy saved" shows there even when the sheet was just closed; iPhone does say. | Save to Files, AirDrop and Google Drive; the name is "Roll For Game <date>.json"; opening it on the other kind of phone shows the right counts. Closing the sheet on iPhone leaves the "Last copy saved" line as it was. On iPad the sheet opens. |
| Friends' on/off switches | Not in the file: they are kept inside friends' downloaded collections, which are left out. | After a restore on a new phone, friends' games are all on. |
| Privacy policy | Nothing is sent by the app, but once a copy is saved to Drive or mailed it is wherever the person put it, unencrypted. The policy text has to mention this, and that the phone's own backup now includes the app's data. | n/a |

## Your own prices (components/OwnPriceSheet.tsx)

| Item | Status | What to look for |
| --- | --- | --- |
| The price dialog, also opened over the "without a price" sheet (a Modal inside a Modal) | Fact in Jest for saving, removing and the list updating. Guess that the nested Modal and the keyboard behave on a phone (`KeyboardAvoidingView`: padding on iOS, height on Android; the field focuses by itself). | On a small iPhone and an Android phone: the keyboard opens and Save, Cancel and "Remove your price" are reachable; one tap on Save works with the keyboard up; closing it leaves the list open and responsive. On a comma-decimal phone, "45,50" saves as 45.50. |

## Region and formatting

| Item | Status | What to look for |
| --- | --- | --- |
| `Intl.DateTimeFormat().resolvedOptions().locale` gives the phone's region in Hermes (Expo Go and a dev build) | Guess. Fine in Node. It may be the language only ("en") with no country on some phones, in which case the app falls back to US (also a guess). | Phone set to UK English or Danish: the Deals footer says GBP/DKK and "shipping to GB/DK". |
| `Intl.NumberFormat` currency formatting in Hermes | Guess. Falls back to "12.50 USD" text if it throws. | Prices show as `£44.99` or `44,99 kr.`, not `44.99 GBP`. |
| Flag emoji from country codes | Fact in code; rendering is a guess. | Flags show next to "Store in the US" (Android fonts sometimes show letters). |

## Links

| Item | Status | What to look for |
| --- | --- | --- |
| `Linking.openURL` on an offer, "See all prices", the logo and "View on BoardGameGeek" | Guess. Only the URL is checked (http/https only, in tests). Errors are swallowed. | Each opens the browser at the right page. The offer link is their redirect (`/item/go?...`) and should land on a store. Nothing happens silently = the URL was refused. |
| Offer links with `utm_*` parameters on item pages | Guess. Kept as given. | They still load. |
| Deep links `/game/<id>` and `/catalog/<id>` | Fact in Jest: `/catalog/<id>` redirects to `/game/<id>`; an unknown non-numeric id (a deleted custom game) shows "This game isn't in your collection anymore". Not tried from a real link. | Opening `rollforgame://catalog/13` and `rollforgame://game/13` both load Catan. |

## Cache and offline

| Item | Status | What to look for |
| --- | --- | --- |
| Prices TTL 3 h, empty results 1 h, details TTL 7 days | Guess. Chosen to respect their terms and keep BGG calls low. | Reopening a game within 3 h should show prices at once; after 3 h they refresh. |
| Stale data note: "Prices from 5 h ago, couldn't refresh." | Fact in tests. | Airplane mode after 3 h: you see old prices and this line with Retry. Retry with the network back replaces them. |
| AsyncStorage limits (100 games of details, 60 of prices) | Guess. | No storage-full errors after browsing hundreds of games; a failed write is ignored anyway. |
| 10 s deadline for prices, 12 s for BGG details, 8 s for the online search | Guess. | On a slow connection an error appears rather than a spinner forever. Too short = errors on a slow but working connection. |
| BGG `/thing` retries in the background after we give up | Known. The details client retries for minutes offline; we only stop waiting after 12 s. | Battery or data use after leaving the page while offline (unlikely to matter). |
| Phone clock changed backwards | Fact in tests: cached entries from the future count as stale. | n/a |

## Search

| Item | Status | What to look for |
| --- | --- | --- |
| Speed on a phone | Guess. About 10 ms per query in Node (the test allows far more). Phones are several times slower, and the first search builds the index (about 20k games). | Typing stays smooth on a mid-range Android phone; the first keystroke does not freeze the UI for more than a moment. |
| Sort stability and `String.prototype.normalize` in Hermes | Fact for sort (ties no longer depend on it); `normalize` is a guess (a fallback exists if it is missing). | Typing "orleans" finds "Orléans"; "7 wonders" lists 7 Wonders first. |
| Non-Latin and emoji input from the phone keyboard | Fact in tests for the text; keyboards are a guess. | Typing with a Japanese, Cyrillic or emoji keyboard shows "No ranked games match" or sensible results and never crashes. |
| Keyboard behaviour: `keyboardShouldPersistTaps`, dismiss on drag, tapping a result | Guess. | One tap opens the game while the keyboard is up. |
| Online "Search all of BGG" | Existing. 8 s, no retry. | Airplane mode shows "Couldn't reach BGG" with a working Retry. |

## Themes

| Item | Status | What to look for |
| --- | --- | --- |
| Theme colors via NativeWind `vars()` on the root view | Fact on web (screenshots of all five themes); guess on iOS/Android. | Switching theme in Settings › Appearance repaints every tab, the game page, the preferences sheet and the Mechanism modal at once. Nothing stays cyan-on-black. |
| Saved theme on restart | Fact in tests (AsyncStorage). | Pick Tabletop, kill the app, reopen: it opens in Tabletop with no flash of Midnight. |
| Match system | Guess on device. | With Match system picked, switching the phone between light and dark mode flips Daylight/Midnight. |
| Heading fonts (Space Grotesk, Fraunces, Fredoka, Cinzel) | Fact on web; guess on device. | Screen titles use the theme's font; if a font fails it falls back to the system font, not blank text. |
| Meeple Pop hard shadow (`boxShadow`) | Guess, needs the new architecture (Expo 54 default). | Cards and the Roll button show a solid offset shadow on both platforms. |
| Match app icon to theme (iPhone) | Fact in tests with a stand-in phone, and the iOS project generates with all icons; never run on an iPhone. | With the switch on, picking a theme changes the home screen icon after iOS's own message. Midnight, Match system, or switching off brings the regular icon back. |
| Regular icon | Guess. | The home screen shows the dark Midnight icon, the same in the phone's light and dark mode. |
| Loading page | Fact in tests and on web; guess on device. | Opening the app shows the Midnight logo first (iOS can't change that part), then the logo in your theme's colors. With Midnight, nothing jumps between the two. |
| Status bar text | Guess. | Dark text on Daylight and Meeple Pop, light text on the dark themes. |

## Not covered anywhere

- iOS and Android layout, dark theme contrast, safe areas, long names wrapping.
- Accessibility (screen readers): labels exist on the main buttons but were not tried.
- The "Powered by BGG" image on a dark background (see TODO.md).
