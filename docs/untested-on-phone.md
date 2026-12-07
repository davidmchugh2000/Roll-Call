# Untested on a phone

Everything in the search and deals feature has been tested in Jest (Node, mocked `fetch` and AsyncStorage) and, for the React parts, with `react-test-renderer`. None of it has run on a real phone yet, and the sandbox that wrote it could not reach boardgameprices.com (proxy 403), so no response was checked against the live API in this session.

**Fact** means checked by a test or in code. **Guess** means nobody has confirmed it. Run `docs/device-checklist.md` for the full manual pass; this file says what is most likely to be wrong.

## BoardGamePrices (services/prices.ts)

| Item | Status | What to look for |
| --- | --- | --- |
| Response shape (`items[].prices[]`, `price`, `product`, `shipping`, `shipping_known`, `stock`, `country`, `versions.lang`, `external_id`, `logo`, `sitename`) | Unconfirmed. The code comments and the test fixture say it was seen in live responses (Dec 2026), but this session could not reach the API to check, so treat it as inferred from their docs until a phone (or a laptop) confirms it. The fixture is hand-trimmed. | Open a game with known offers. If Deals shows "No deals found" or the "didn't give us usable prices" error for a popular game (Catan, 13), the shape differs. Log `await (await fetch(priceUrl(['13'], deviceRegion()))).text()` once and compare with `__tests__/helpers/pricesFixture.ts`. |
| Deal ordering: in stock first, then stores in the user's destination country, then cheapest total (`bestDeals`) | Product guess. A US user saw a GB store first ("$38.42 incl. $24.59 shipping") because it was the cheapest total. Home stores now win even when they cost more, on the theory that customs, returns and delivery time make foreign stores worse. For euro countries the destination is DE, so a French user sees German stores first and other EU stores as foreign. | Is the first deal the one David would buy? Is a much cheaper foreign store buried at the bottom of five? Consider showing one foreign deal separately. |
| Shipping setting ("Prices include shipping", `dealPriceMode`) | Fact in Jest for the numbers, the sort and the saved value; the switch itself is a plain React Native `Switch` and was not tried. Guess: the default is "with shipping", and a deal with unknown shipping is ranked by its product price in both modes, so it can look cheaper than it will be (the "+ shipping" line is the only warning). The breakdown line (`product + shipping`) ignores any `fee`, so it may not add up to the total on stores that charge one. | The switch looks right in Settings and keeps its position after a restart. Flipping it reorders the deals as expected. Does "$38.42" with "$13.83 + $24.59 shipping" match what the store charges? |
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

## One game page (app/game/[id].tsx)

| Item | Status | What to look for |
| --- | --- | --- |
| Every game opens `/game/<id>`; `/catalog/<id>` redirects there | Fact in Jest (mocked router); the real redirect is a guess. The page is still presented as a modal (as the collection game page was), so Search now opens it as a modal sheet on iOS rather than a pushed screen. | Opening a game from Search, Collection, a roll result and Friends all look the same. The base-game link inside an expansion opens another sheet on top: is that fine, or should the page be a normal pushed screen? |
| Collection games now fetch BGG details too (cached 7 days, 100 games) | Guess that the extra BGG calls are fine. The page shows the saved collection data at once and replaces it with BGG's when it arrives. | Opening many collection games in a row doesn't get BGG errors; the numbers don't visibly jump. |
| Players card (components/PlayerCountCard.tsx, services/playerCounts.ts): one chip per count, filled = best, outlined = good, faded = not recommended / under 5 votes | Fact in Jest (Wingspan, Codenames, too few votes, custom games, catalog lists only). Guesses: counts outside the box (BGG's "8+") show only when voters call them best or good; a poll where no count reaches 5 votes is treated as no poll (all outlined, no legend) rather than all faded; a range over 10 counts is cut to 9 chips plus one "N+" chip; "best" is playerCountSummary's rule (best votes at least as many as recommended and not recommended). The card is one accessibility element with a spoken summary. | Do the chips match BGG's poll page? Is the faded style visible enough (opacity 0.55) in light themes? Does VoiceOver read the card sensibly? |
| Complexity sheet (components/ComplexitySheet.tsx, services/complexityChart.ts) | Fact in Jest for the numbers, the sentence, the dot choice and the label overlap rule. Layout is a guess: the chart is 40 View bars plus absolutely positioned dots (percent `left`), label widths are estimated at 5.6 px per character, so labels may still touch or be dropped too eagerly. Guesses: dots are the 5 shelf games with the best rank in the bundled search index (unranked last), base games only, friends' games left out; a game rated in preferences uses that weight and a hollow dot; "Heavier than N of M" leaves ties out and compares an owned game with the *other* games; the sheet is a transparent Modal sliding up (not pageSheet) so it sits at the bottom. | Sheet slides up and closes with Done, backdrop and Android back. Dots and labels line up with the bars on a narrow phone (iPhone SE) and a wide one. Long names ("Twilight Imperium") shorten to "Twilight Imper…". |
| **The weight curve is a GUESS** (data/weightCurve.json, `guess: true`) | Guess. This sandbox could not reach BGG (proxy 403), so the curve is a made-up gamma shape (peak about 2.0, mean about 2.35, tail to 5), not measured. The only public weight data found was an unlicensed 2019 mirror of BGG API answers on GitLab, which was not used. The sheet's caption says the curve is an estimate while `guess` is true. | Before release run `BGG_TOKEN=<token> node scripts/build-weight-curve.js` (top 5,000 ranked games, 20 ids per request, about 5 minutes) and commit the new JSON; the caption then switches to "Curve: about 5,000 top-ranked BGG games." |
| Preferences moved behind an "Edit" sheet; Save closes the sheet | Fact in Jest for saving. Guess: "Any"/"BGG's" are the labels for no preference. | The sheet opens, saves and cancels; the Collection list's ★ line updates. |
| Custom-game delete | New on this page (the store action existed but no screen used it). Fact in Jest. | Delete asks first, then the game is gone from Collection. |
| Friend games show no preferences | Product guess: preferences are for games in your collection. Before, friend games had the preferences editor. | Does anyone miss setting preferences on a friend's game? |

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
| Status bar text | Guess. | Dark text on Daylight and Meeple Pop, light text on the dark themes. |

## Not covered anywhere

- iOS and Android layout, dark theme contrast, safe areas, long names wrapping.
- Accessibility (screen readers): labels exist on the main buttons but were not tried.
- The "Powered by BGG" image on a dark background (see TODO.md).
