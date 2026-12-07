# Roadmap thread TODO (branch claude/project-thread-oulsi9)

Based on PR #2 (claude/project-thread-2m5tjl), which is based on PR #1.

## Done
- Bundled search index (top 20k ranked BGG games, scripts/build-search-index.js, source: recommend.games mirror of BGG ranks dump)
- Fuzzy as-you-type search (services/search.ts) + Search tab
- Catalog game page (app/catalog/[id].tsx) with cached BGG details (7 days) and BoardGamePrices deals (cached 3 h)

## Left
- Rebase onto David's real 1.1 code once it is committed (do NOT re-implement 1.1; a discarded draft is in project files roadmap-thread/phase0-reimpl-draft.bundle)
- Check on a device: boardgameprices call, their logo, Intl region in Hermes
- `sitename` param is "Roll For Game"; David may want a URL
- Link catalog page to /game/[id] for games already owned; "Add to collection"
- Online BGG fallback search is slow to fail offline (retry loop)
- Settings "Powered by BGG" logo low contrast on dark background
- Phase 1: CI, delete proxy/
