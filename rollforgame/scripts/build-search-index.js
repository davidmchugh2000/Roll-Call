#!/usr/bin/env node
// Builds data/search-index.json: the ranked BGG board games (no expansions)
// that the Search tab looks through on the device. Run before each release.
//
//   npm run build-search-index                       (top 20,000 from the mirror)
//   npm run build-search-index -- --limit 32000      (more games, bigger app)
//   npm run build-search-index -- --csv ~/Downloads/boardgames_ranks.csv
//
// Source: BGG's own daily data dump (boardgames_ranks.csv). BGG only serves it
// to logged-in users (boardgamegeek.com/data_dumps/bg_ranks), so by default the
// script takes the newest copy from the public Recommend.Games mirror on
// GitLab, which collects that dump every day, unchanged:
//   https://gitlab.com/recommend.games/bgg-ranking-historicals (dumps/)
// To use a dump you downloaded yourself, unzip it and pass --csv.
//
// Output: one game per line so git diffs stay readable:
//   {"v":1, ..., "games":[
//   [224517,"Brass: Birmingham",2018,1],
//   ...]}
// Each game is [bggId, name, yearPublished (0 = unknown), rank].
//
// BGG data terms: the index is only used to find games. Do not use it (or
// anything from the BGG API) to train AI/ML models, and keep the
// "Powered by BGG" attribution wherever the data is shown.
const fs = require('fs');
const path = require('path');

const MIRROR_PROJECT = 'recommend.games%2Fbgg-ranking-historicals';
const GITLAB_API = `https://gitlab.com/api/v4/projects/${MIRROR_PROJECT}`;
const DEFAULT_LIMIT = 20000;
const DEFAULT_OUT = path.join(__dirname, '..', 'data', 'search-index.json');

function parseArgs(argv) {
  const opts = { limit: DEFAULT_LIMIT, out: DEFAULT_OUT, csv: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--limit') opts.limit = parseInt(argv[++i], 10);
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a === '--csv') opts.csv = path.resolve(argv[++i]);
    else if (a === '-h' || a === '--help') {
      console.log('Usage: build-search-index [--limit N] [--csv boardgames_ranks.csv] [--out file.json]');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }
  if (!Number.isFinite(opts.limit) || opts.limit < 1) {
    console.error('--limit must be a positive number');
    process.exit(1);
  }
  return opts;
}

/** Minimal RFC 4180 CSV parser (quoted fields, "" escapes, CRLF). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Ranked base games from a boardgames_ranks.csv, best rank first. */
function rankedGames(csvText, limit) {
  const [header, ...rows] = parseCsv(csvText.replace(/^﻿/, ''));
  const col = (name) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`CSV has no "${name}" column (got: ${header.join(',')})`);
    return i;
  };
  const iId = col('id');
  const iName = col('name');
  const iYear = col('yearpublished');
  const iRank = col('rank');
  const iExp = col('is_expansion');

  const games = [];
  for (const r of rows) {
    if (r.length < header.length) continue;
    const rank = parseInt(r[iRank], 10);
    if (!(rank > 0) || r[iExp] === '1') continue;
    const id = parseInt(r[iId], 10);
    const name = r[iName].trim();
    if (!(id > 0) || !name) continue;
    const year = parseInt(r[iYear], 10);
    games.push([id, name, Number.isFinite(year) ? year : 0, rank]);
  }
  games.sort((a, b) => a[3] - b[3]);
  return games.slice(0, limit);
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.json();
}

/** Newest dump in the mirror: the file added by the latest commit to dumps/. */
async function fetchMirrorDump() {
  const [latest] = await getJson(`${GITLAB_API}/repository/commits?path=dumps&per_page=1`);
  if (!latest) throw new Error('Mirror has no commits under dumps/');
  const diff = await getJson(`${GITLAB_API}/repository/commits/${latest.id}/diff`);
  const file = diff.map((d) => d.new_path).find((p) => /^dumps\/.+\.csv$/.test(p));
  if (!file) throw new Error(`Latest dumps/ commit ${latest.short_id} added no CSV`);
  const url = `${GITLAB_API}/repository/files/${encodeURIComponent(file)}/raw?ref=${latest.id}`;
  console.log(`Downloading ${file} (commit ${latest.short_id}) ...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return { text: await res.text(), source: `gitlab.com/recommend.games/bgg-ranking-historicals/${file}` };
}

function serialize(meta, games) {
  const head = JSON.stringify({ ...meta, games: [] }).slice(0, -2);
  return `${head}\n${games.map((g) => JSON.stringify(g)).join(',\n')}\n]}\n`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { text, source } = opts.csv
    ? { text: fs.readFileSync(opts.csv, 'utf8'), source: path.basename(opts.csv) }
    : await fetchMirrorDump();

  const games = rankedGames(text, opts.limit);
  if (games.length < Math.min(opts.limit, 1000)) {
    throw new Error(`Only ${games.length} ranked games found; refusing to write a tiny index`);
  }
  const meta = {
    v: 1,
    source: `BoardGameGeek data dump (${source})`,
    generatedAt: new Date().toISOString().slice(0, 10),
    sample: false,
    count: games.length,
    fields: ['id', 'name', 'year', 'rank'],
  };
  const json = serialize(meta, games);
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, json);
  const gz = require('zlib').gzipSync(json).length;
  console.log(
    `Wrote ${games.length} games to ${path.relative(process.cwd(), opts.out)}: ` +
      `${(Buffer.byteLength(json) / 1024).toFixed(0)} KB (${(gz / 1024).toFixed(0)} KB gzipped)`
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { parseCsv, rankedGames, serialize };
