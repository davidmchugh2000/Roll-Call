# Device test checklist

Manual checks to run on a real phone (Expo Go or a dev build).

## Search tab
- [ ] Typing shows results as you type, with no visible lag
- [ ] Typos still find the game (e.g. "catann", "carcasone", "wingspn")
- [ ] Tapping a result opens the game page (the same page as a game in your collection)
- [ ] "Search all of BGG" returns extra results online
- [ ] "Search all of BGG" in airplane mode fails within about 8 s with "Couldn't reach BGG" and a working Retry

## Game page (one page for every game)
- [ ] A searched game shows image, the Players card, Time and Complexity chips, Deals, description, designers, mechanics
- [ ] A game in your collection (from the Collection tab, a roll result, or Search) opens the same page with the same Deals, plus one "Your preferences" row and an "Include in rolls" switch
- [ ] "Your preferences" shows a one-line summary (e.g. "3, 4 players · 60 min · Medium") or "None set"; tapping it opens a sheet; Save updates the summary and the Collection list's ★ line; Cancel changes nothing; "Clear all" empties them
- [ ] The "Include in rolls" switch matches the Collection tab's toggle both ways
- [ ] "Remove from collection…" (small red text near the bottom) asks Remove (this session) / Always Exclude and goes back
- [ ] A custom game opens with its typed-in players, time and complexity, a "Custom game" tag, no Deals and no BGG link; "Delete this game…" deletes it after asking
- [ ] A friend's game (Friends tab) shows "<name>'s game", Deals, and no preferences
- [ ] Airplane mode: a collection game still shows its players, time and complexity from the saved collection (no error box)
- [ ] An expansion shows the Expansion tag and a link to its base game
- [ ] "View on BoardGameGeek" opens the right page
- [ ] Old link `rollforgame://catalog/13` opens the same page as `rollforgame://game/13`
- [ ] The page still feels uncluttered in every theme

## Game page: Players card
- [ ] One "Players" card replaces the old Players / Best with / Recommended chips; "Best 3–4" sits on the right of its header (Wingspan)
- [ ] One small chip per count in the box: filled = best, outlined = good, faded = not recommended or too few votes; the legend line under them reads "Filled = best · outlined = good · faded = not recommended"
- [ ] Codenames (2–8) reads "Best 4, 6 or 8" with 2 and 3 faded; an "8+" chip appears only when voters like 8+
- [ ] A party game with a huge box range (e.g. Telestrations 4–12, or one up to 99) ends in one "N+" chip instead of a long row
- [ ] A custom game shows its range as outlined chips, no "Best" text and no legend; a game with no player numbers shows no card
- [ ] The chips stay readable in every theme, faded ones included; VoiceOver/TalkBack reads the card as one sentence ("2 to 8 players. Best with 4, 6 or 8. …")

## Game page: Complexity sheet
- [ ] The Complexity chip has a small chevron; tapping it slides a sheet up from the bottom; Done, tapping the dimmed area and Android back all close it
- [ ] The title reads e.g. "Complexity · Wingspan · 2.45 of 5 · Medium Light" and wraps instead of being cut off
- [ ] The curve (thin bars) peaks on the light side with a tail to 5; this game's bar and line are in the accent color with its name above
- [ ] Up to 5 of your games show as dots under the curve (your best-ranked ones); labels never overlap (one is dropped instead); a game you rated yourself in preferences has a hollow dot and "your rating"
- [ ] The sentence reads e.g. "Heavier than 4 of your 10 games. Closest on your shelf: Catan and Pandemic."; with no games of your own the sheet shows just the curve and this game
- [ ] The caption says the curve is an estimate until scripts/build-weight-curve.js has been rerun with real BGG data; afterwards "Curve: about 5,000 top-ranked BGG games."
- [ ] Axis labels "1 Light", "3", "5 Heavy" line up under the bars; everything follows the theme (try Daylight and Dungeon)
- [ ] With VoiceOver/TalkBack the chip says "Complexity Medium Light, 2.5 of 5. Show how it compares"

## Deals
- [ ] The Deals section loads prices in your region and currency (check the flag and currency symbol)
- [ ] The BoardGamePrices logo shows
- [ ] Each offer row starts with the store, e.g. "🇺🇸 Store in the US" (BoardGamePrices doesn't send store names), then the price detail; price and stock on the right
- [ ] The footer says "BoardGamePrices.com names the store when you tap a price"
- [ ] Tapping an offer opens boardgameprices.com in the browser, which then shows or opens the store
- [ ] A game with no offers shows "No deals found in <your region>."
- [ ] Airplane mode with prices cached over 3 hours ago: old prices show "Prices from N h ago, couldn't refresh." and Retry works once back online

## Deals: shipping setting
- [ ] Settings has a "Deals" section with a "Prices include shipping" switch, on by default
- [ ] On: each deal's big number is the total, with "$product + $shipping shipping" underneath (or "+ shipping" when unknown, "Free shipping" when free)
- [ ] Off: the big number is the product price, with "$total incl. shipping" underneath (or "shipping unknown")
- [ ] Flipping the switch and going back to a game page changes the numbers and can reorder the list (cheapest by the shown price, after in-stock and home-country stores)
- [ ] The choice is still there after force-quitting and reopening the app

## Deals: stores in my country
- [ ] Settings > Deals has an "Only stores in my country" switch under "Prices include shipping", on by default
- [ ] On: a popular game shows only stores in your country (the "Store in <country>" line), plus a small grey "Show N stores abroad" under the list (no link if nothing is hidden)
- [ ] Tapping "Show N stores abroad" adds the foreign stores to the list; leaving the page and coming back hides them again, and the Settings switch is still on
- [ ] A game that only foreign stores sell says "No stores in <your country> have this game" with the same link, and the link shows them
- [ ] Off: stores abroad are listed (after the ones in your country) and there is no link
- [ ] The switch keeps its position after force-quitting and reopening the app
- [ ] Euro phone: stores in other euro countries count as yours (a guess)
- [ ] The Deals section still looks uncluttered: no extra buttons or chips besides the one grey link

## Offline and cache
- [ ] Airplane mode: a game you viewed before still opens with cached details
- [ ] Airplane mode: a game you never viewed shows the error message and Retry, not an endless spinner
- [ ] Reopen a game page within 3 hours: deals appear at once from cache with a cache age
- [ ] After 3 hours (or a fresh install) deals are fetched again

## Branding
- [ ] "Powered by BGG" is visible on the Search tab and the game page
- [ ] "Powered by BGG" in Settings is readable on the dark background
