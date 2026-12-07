#!/usr/bin/env node
// Builds data/weightCurve.json: how BGG complexity ("weight", 1-5) is spread
// across the top-ranked games, as 40 bins of 0.1. The game page's Complexity
// sheet draws it as a curve and marks the game and the player's shelf on it.
// Run before each release:
//
//   BGG_TOKEN=<token> node scripts/build-weight-curve.js             (top 5,000 games)
//   BGG_TOKEN=<token> node scripts/build-weight-curve.js --limit 2000
//   node scripts/build-weight-curve.js --guess                      (no network: an estimated shape, marked guess)
//
// Source: BGG XML API 2 /thing?stats=1 for the best-ranked ids in
// data/search-index.json (build that first), 20 ids per request, at least
// 1 s apart, with the same Bearer token the app uses (README: "BGG API
// token"; pass the plain token, not secrets.ts). About 250 requests, ~5 min.
// Behind an HTTPS proxy, run it with NODE_USE_ENV_PROXY=1 (Node 22.21+).
//
// Only the bin counts are written, no per-game data. BGG data terms apply:
// keep the "Powered by BGG" attribution, and don't use BGG data to train
// AI/ML models.
const fs = require('fs');
const path = require('path');

const API = 'https://boardgamegeek.com/xmlapi2/thing';
const DEFAULT_LIMIT = 5000;
const BINS = 40;
const MIN_WEIGHT = 1;
const MAX_WEIGHT = 5;
const BATCH = 20;
const GAP_MS = 1100;
const INDEX = path.join(__dirname, '..', 'data', 'search-index.json');
const DEFAULT_OUT = path.join(__dirname, '..', 'data', 'weightCurve.json');

function parseArgs(argv) {
  const opts = { limit: DEFAULT_LIMIT, out: DEFAULT_OUT, guess: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--limit') opts.limit = parseInt(argv[++i], 10);
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a === '--guess') opts.guess = true;
    else if (a === '-h' || a === '--help') {
      console.log('Usage: BGG_TOKEN=... build-weight-curve [--limit N] [--out file.json] | --guess');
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

/** Bin index for a weight; weights outside 1-5 are clamped. */
function binOf(weight, bins = BINS) {
  const f = (weight - MIN_WEIGHT) / (MAX_WEIGHT - MIN_WEIGHT);
  return Math.min(bins - 1, Math.max(0, Math.floor(f * bins)));
}

/** Counts per bin. Weight 0 means nobody voted; those games are skipped. */
function binWeights(weights, bins = BINS) {
  const counts = new Array(bins).fill(0);
  for (const w of weights) {
    if (!Number.isFinite(w) || w <= 0) continue;
    counts[binOf(w, bins)]++;
  }
  return counts;
}

/** id -> average weight from a /thing?stats=1 response. */
function parseWeights(xml) {
  const out = new Map();
  const itemRe = /<item\b[^>]*\bid="(\d+)"[^>]*>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = itemRe.exec(xml))) {
    const w = /<averageweight\b[^>]*\bvalue="([\d.]+)"/.exec(m[2]);
    if (w) out.set(Number(m[1]), parseFloat(w[1]));
  }
  return out;
}

/**
 * A made-up but plausible shape, for when BGG can't be reached: a gamma curve
 * over (weight - 1) peaking at 2.0, mean about 2.35, long tail to 5. Marked
 * guess: true so the app says it's an estimate.
 */
function guessCurve(total = DEFAULT_LIMIT, bins = BINS) {
  const k = 3.86;
  const theta = 0.35;
  const width = (MAX_WEIGHT - MIN_WEIGHT) / bins;
  const density = Array.from({ length: bins }, (_, i) => {
    const x = (i + 0.5) * width;
    return Math.pow(x, k - 1) * Math.exp(-x / theta);
  });
  const sum = density.reduce((a, b) => a + b, 0);
  return density.map((d) => Math.round((d / sum) * total));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchBatch(ids, token) {
  const url = `${API}?id=${ids.join(',')}&stats=1`;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/xml' } });
    if (res.status === 200) {
      const text = await res.text();
      if (text.includes('<items')) return parseWeights(text);
    } else if (res.status === 401 || res.status === 403) {
      throw new Error(`BGG answered ${res.status}: check BGG_TOKEN`);
    }
    // 202 (queued), 429 (too fast) and 5xx: wait longer each time.
    await sleep(Math.min(2000 * 2 ** attempt, 30000));
  }
  throw new Error(`BGG kept failing for ids ${ids[0]}…`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let meta;
  let bins;
  if (opts.guess) {
    bins = guessCurve(opts.limit);
    meta = { source: 'GUESS: estimated shape, not measured. Rerun with BGG_TOKEN before release.', guess: true };
  } else {
    const token = process.env.BGG_TOKEN;
    if (!token) throw new Error('Set BGG_TOKEN to a BGG XML API token (or pass --guess)');
    const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
    const ids = index.games
      .slice()
      .sort((a, b) => a[3] - b[3])
      .slice(0, opts.limit)
      .map((g) => g[0]);
    const weights = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const started = Date.now();
      const got = await fetchBatch(ids.slice(i, i + BATCH), token);
      weights.push(...got.values());
      process.stdout.write(`\r${Math.min(i + BATCH, ids.length)}/${ids.length} games`);
      await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
    }
    process.stdout.write('\n');
    bins = binWeights(weights);
    meta = { source: `BGG XML API 2 averageweight, top ${ids.length} ranked games of data/search-index.json`, guess: false };
  }
  const games = bins.reduce((a, b) => a + b, 0);
  if (!opts.guess && games < Math.min(opts.limit, 1000) * 0.9) {
    throw new Error(`Only ${games} games had a weight; refusing to write a thin curve`);
  }
  const out = {
    v: 1,
    ...meta,
    generatedAt: new Date().toISOString().slice(0, 10),
    games,
    min: MIN_WEIGHT,
    max: MAX_WEIGHT,
    bins,
  };
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, `${JSON.stringify(out, null, 1).replace(/\n {2,}(\d+,?)/g, ' $1')}\n`);
  console.log(`Wrote ${games} games in ${bins.length} bins to ${path.relative(process.cwd(), opts.out)}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { binOf, binWeights, parseWeights, guessCurve, BINS };
