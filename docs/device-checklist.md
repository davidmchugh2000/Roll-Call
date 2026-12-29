# Device test checklist

Manual checks to run on a real phone (Expo Go or a dev build).

## Search tab
- [ ] Typing shows results as you type, with no visible lag
- [ ] Typos still find the game (e.g. "catann", "carcasone", "wingspn")
- [ ] Tapping a result opens the game page (the same page as a game in your collection)
- [ ] "Search all of BGG" returns extra results online
- [ ] "Search all of BGG" in airplane mode fails within about 8 s with "Couldn't reach BGG" and a working Retry

## Swipe to go back (iPhone)
- [ ] Swiping right from the left edge goes back from the game page (opened from Search, Collection, a roll result, Friends and the wishlist), the wishlist, and an "Add friend" link
- [ ] From a game opened on top of another game, one swipe goes back one page
- [ ] The game page's picture starts below the status bar, and the clock stays readable in every theme
- [ ] Dragging down closes the preferences, Mechanism, Add custom game and "without a price" sheets

## Wishlist: search, sort and filter
- [ ] Typing in "Search wishlist…" narrows the list; the clear button empties it
- [ ] The sliders button opens "Sort and filter"; the keyboard closes first and doesn't cover the "Show N games" button
- [ ] Dragging the play time slider is smooth and doesn't drag the sheet down; swiping the sheet down closes it
- [ ] Sorting by Complexity or picking a complexity loads it from BGG within a few seconds the first time, and at once after that
- [ ] The sort is kept after restarting the app; filters and search are not

## Wishlist tag in Search
- [ ] With Settings > Show wishlist on, searching a game on your BGG wishlist shows a gift and "Wishlist" on its row, also in "Search all of BGG" results; other rows look as before
- [ ] An owned game that is also wishlisted shows both on one line; a long friend name is cut short, not the tag
- [ ] The tag is readable in every theme, and VoiceOver reads "Wishlist" with the row without reading the icon
- [ ] With the setting off, no tags show

## Dice icon
- [ ] The die on the Roll tab, the Roll button, the tumble while rolling, first-run setup and games with no picture is a drawn die in the theme's colors, never a "?" box (some iOS simulators cannot draw emoji)
- [ ] Roll 3 and vote, "Pass the phone" shows a phone icon

## Game page (one page for every game)
- [ ] A searched game shows image, the Players card, Time and Complexity chips, Deals, description, designers, mechanics
- [ ] A game in your collection (from the Collection tab, a roll result, or Search) opens the same page with the same Deals, plus one "Your preferences" row and an "Include in rolls" switch
- [ ] "Your preferences" shows a one-line summary (e.g. "3, 4 players · 60 min · Medium") or "None set"; tapping it opens a sheet; Save updates the summary and the Collection list's ★ line; Cancel changes nothing; "Clear all" empties them
- [ ] "Log a play" logs today in one tap; "Change day" in the bar at the bottom opens a calendar with Today and Yesterday on top; days to come can't be tapped; Android's back button closes it; the play dates (tap "Played ...") have "Add an earlier play"
- [ ] The "Include in rolls" switch matches the Collection tab's toggle both ways
- [ ] "Hide from collection…" (small text near the bottom) asks once, says it can be brought back in Settings, and goes back; Settings > Hidden games lists it and Restore brings it back
- [ ] A custom game opens with its typed-in players, time and complexity, a "Custom game" tag, no Deals and no BGG link; "Delete this game…" deletes it after asking
- [ ] A friend's game (Friends tab) shows "<name>'s game", Deals, and no preferences
- [ ] Airplane mode: a collection game still shows its players, time and complexity from the saved collection (no error box)
- [ ] An expansion shows the Expansion tag and a link to its base game
- [ ] "View on BoardGameGeek" opens the right page
- [ ] Old link `rollforgame://catalog/13` opens the same page as `rollforgame://game/13`
- [ ] The page still feels uncluttered in every theme

## Game page: Roll something similar
- [ ] A game with mechanics or a weight (searched, owned, a friend's) shows a small "Roll something similar" text link with a shuffle icon under its facts; a custom game with no weight has none
- [ ] Tapping it shows a roll result card (same look as Roll) with a reason line such as "Shares Engine Building and Hand Management · similar weight"; the pick feels close to the game (try Wingspan, Catan, a heavy game)
- [ ] Tapping again ("Roll another similar") gives a different game among the closest few, and does not repeat until they were all shown
- [ ] Tapping the card opens that game's page on top
- [ ] It draws from the Roll pool: with Roll filters set (e.g. 6 players) it respects them; with a friend picked in Who's playing, that friend's games can come up
- [ ] Nothing close: "Nothing close enough in your games with these filters." with "Clear filters", which resets Roll's filters (and Who's playing) and tries again; with no filters set it just says "Nothing close enough in your games."
- [ ] Works in airplane mode (no network needed)
- [ ] The page still feels uncluttered with the link there

## Game page: Players card
- [ ] One "Players" card replaces the old Players / Best with / Recommended chips; header "Players · 1–5" on the left, "Best 3–4" on the right (Wingspan)
- [ ] One column per count: yes votes grow up from a short line (best solid, recommended outlined on top), not-recommended votes hang below the line in red; a count's bars match BGG's poll page roughly (all counts on one scale, the busiest count fills the height)
- [ ] Best counts have a tinted column and a bold number; not-recommended counts (more no than yes) have their number struck through; counts with under 5 votes are faded
- [ ] Codenames (2–8) reads "Best 4, 6 or 8", 2 and 3 struck through with long red bars; an "8+" column appears only when voters like 8+
- [ ] The legend under the bars reads "Best · Good · Not recommended (below the line)" and wraps rather than being cut off on a narrow phone (iPhone SE)
- [ ] A party game with a huge box range (e.g. Telestrations 4–12, or one up to 99) ends in one "N+" column instead of a long row, and the columns still fit the card
- [ ] A searched game viewed before this update (cached details without the raw poll) shows full-height bars: dark shade for best, light shade for good, the rest faded, no red and no "below the line" in the legend; once the cached details are refetched (after a week) it shows real bars
- [ ] A custom game shows only "Players · 2–5", no bars, no "Best" and no legend; a game with no player numbers shows no card
- [ ] The red reads as "bad" in every theme, and is told apart from Pop's orange-red primary by direction (below the line)
- [ ] VoiceOver/TalkBack reads the card as one sentence ("2 to 8 players. Best with 4, 6 or 8. Recommended with 4 to 8+. Not recommended with 2 to 3.")

## Game page: Complexity sheet
- [ ] The Complexity chip has a small chevron; tapping it slides a sheet up from the bottom; Done, tapping the dimmed area and Android back all close it
- [ ] A grab handle, the title "Complexity" and under it e.g. "Wingspan · 2.45 of 5 · Medium Light"
- [ ] "EFFORT TO LEARN" top left; the ramp rises slowly then steeply from left to right, its area a faint fill under a smooth, stronger line with no visible steps; no two dots crowd each other
- [ ] Dashed lines at weight 2 and 3.5; under the line "Light / quick teach", "Medium / one rules read", "Heavy / an evening to learn", the band this game is in a little brighter
- [ ] This game is an accent-colored point on the ramp with "Wingspan 2.45" above it on an accent line; for a heavy game (e.g. Mage Knight 4.3) the label moves beside the point and stays inside the chart
- [ ] Up to 5 of your games (best-ranked ones) are dots on the ramp; labels never overlap each other, the dots or the ramp line (a crowded label is dropped, its dot stays); labels stacked higher have a thin line down to their dot; a game you rated yourself says "your rating" under its name
- [ ] The sentence reads e.g. "A small step up from Catan. Terraforming Mars is a much bigger climb." with the names in bold; the heaviest game on your shelf says "Nothing on your shelf is heavier."; the lightest "Lighter than anything on your shelf."; with no games of your own it reads e.g. "Medium: one rules read."
- [ ] The footnote reads "Each point of BGG weight feels like more work than the last, so the curve gets steeper. Dots: your 5 most popular games."
- [ ] Everything follows the theme (try Daylight and Dungeon); on a narrow phone (iPhone SE) the band words wrap rather than overlap
- [ ] With VoiceOver/TalkBack the chip says "Complexity Medium Light, 2.5 of 5. Show how it compares"; the chart reads one summary ("Effort to learn rises steeply with BGG complexity. Wingspan sits at 2.45, low on the curve: one rules read. Your games: …")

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
- [ ] The Deals section still looks uncluttered: no extra buttons besides the one grey link, and edition chips only for a game that has other editions

## Deals: editions
- [ ] Brass: Birmingham shows "Standard · $…" (picked) and "Deluxe · $…" under the Deals header; tapping Deluxe lists only its deals, and "See all prices" opens that edition
- [ ] The Castles of Burgundy also shows its Special and Limited editions, a moment after the deals
- [ ] A game with one edition shows no chips
- [ ] Twilight Imperium: Fourth Edition shows no chips for the third edition, and no chip anywhere is just a year or a language
- [ ] A sold-out edition says "sold out", and one only sold abroad shows that price with "abroad" ("Deluxe · $176 abroad")
- [ ] On a game you own, picking Deluxe shows "Use $… as your price"; it opens the price dialog filled in, and nothing changes until Save

## Offline and cache
- [ ] Airplane mode: a game you viewed before still opens with cached details
- [ ] Airplane mode: a game you never viewed shows the error message and Retry, not an endless spinner
- [ ] Reopen a game page within 3 hours: deals appear at once from cache with a cache age
- [ ] After 3 hours (or a fresh install) deals are fetched again

## Branding
- [ ] "Powered by BGG" is visible on the Search tab and the game page
- [ ] "Powered by BGG" in Settings is readable on the dark background

## Backup and restore
- [ ] Settings > Backup > Save a copy opens the share sheet with one file; Save to Files works, and "Last copy saved <date>" shows (iPhone only: Android doesn't say if the file was saved)
- [ ] On a phone with no data, "Restore from a copy" on the first screen opens the file picker, then shows what is in the copy; Cancel changes nothing, Restore brings it all back and the BGG collection loads by itself
- [ ] A copy from an iPhone restores on Android, and the other way around
- [ ] A photo or another app's file is refused with a plain sentence
- [ ] The app's data comes back with the phone's own backup (iCloud Backup, Google backup)

## Settings: privacy and deleting data
- [ ] About shows "Privacy policy (coming soon)" in grey, not tappable, until `PRIVACY_POLICY_URL` is set; once set, "Privacy policy" is a link that opens the browser
- [ ] "Delete all my data" is the last row of Settings, in red, alone
- [ ] Tapping it asks "Delete all my data?" with "This removes your username, saved collections, friends, play log, recent searches, preferences, your own prices, hidden games and cached prices from this phone. It can't be undone. Copies you saved elsewhere stay where they are." and Cancel / Delete (red on iOS)
- [ ] Cancel changes nothing
- [ ] Delete lands on Roll's first-run username field; Collection and Friends are empty; Search shows no recent searches; the play log is empty; Settings shows no username; the theme is back to Midnight; Roll filters are reset
- [ ] Force-quit and reopen after Delete: still first-run, nothing comes back (no old collection, friends, exclusions or preferences)
- [ ] Opening a game you viewed before Delete fetches its details and prices again (the caches were cleared)
- [ ] During a sync (Save & Sync, then tap Delete at once) Delete still goes ahead; when the sync would have finished, nothing comes back (Collection stays empty, no username)
