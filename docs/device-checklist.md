# Device test checklist

Manual checks to run on a real phone (Expo Go or a dev build).

## Search tab
- [ ] Typing shows results as you type, with no visible lag
- [ ] Typos still find the game (e.g. "catann", "carcasone", "wingspn")
- [ ] Tapping a result opens the catalog page
- [ ] "Search all of BGG" returns extra results online
- [ ] "Search all of BGG" in airplane mode fails within about 8 s with "Couldn't reach BGG" and a working Retry

## Catalog page
- [ ] BGG details load: image, players, time, complexity, best with, description, designers, mechanics
- [ ] A game you own shows "In your collection" and "Open" goes to its game page
- [ ] An expansion shows the Expansion tag and a link to its base game
- [ ] "View on BoardGameGeek" opens the right page

## Deals
- [ ] The Deals section loads prices in your region and currency (check the flag and currency symbol)
- [ ] The BoardGamePrices logo shows
- [ ] Tapping an offer opens boardgameprices.com in the browser
- [ ] A game with no offers shows "No deals found in <your region>."
- [ ] Airplane mode with prices cached over 3 hours ago: old prices show "Prices from N h ago, couldn't refresh." and Retry works once back online

## Deals: shipping setting
- [ ] Settings has a "Deals" section with a "Prices include shipping" switch, on by default
- [ ] On: each deal's big number is the total, with "$product + $shipping shipping" underneath (or "+ shipping" when unknown, "Free shipping" when free)
- [ ] Off: the big number is the product price, with "$total incl. shipping" underneath (or "shipping unknown")
- [ ] Flipping the switch and going back to a catalog page changes the numbers and can reorder the list (cheapest by the shown price, after in-stock and home-country stores)
- [ ] The choice is still there after force-quitting and reopening the app

## Deals: stores in my country
- [ ] Settings > Deals has an "Only stores in my country" switch under "Prices include shipping", on by default
- [ ] On: a popular game shows only stores in your country (the "Store in XX" line), plus a small grey "Show N stores abroad" under the list (no link if nothing is hidden)
- [ ] Tapping "Show N stores abroad" adds the foreign stores to the list; leaving the page and coming back hides them again, and the Settings switch is still on
- [ ] A game that only foreign stores sell says "No stores in <your country> have this game" with the same link, and the link shows them
- [ ] Off: stores abroad are listed (after the ones in your country) and there is no link
- [ ] The switch keeps its position after force-quitting and reopening the app
- [ ] Euro phone: stores in other euro countries count as yours (a guess)
- [ ] The Deals section still looks uncluttered: no extra buttons or chips besides the one grey link

## Offline and cache
- [ ] Airplane mode: a game you viewed before still opens with cached details
- [ ] Airplane mode: a game you never viewed shows the error message and Retry, not an endless spinner
- [ ] Reopen a catalog page within 3 hours: deals appear at once from cache with a cache age
- [ ] After 3 hours (or a fresh install) deals are fetched again

## Branding
- [ ] "Powered by BGG" is visible on the Search tab and the catalog page
- [ ] "Powered by BGG" in Settings is readable on the dark background
