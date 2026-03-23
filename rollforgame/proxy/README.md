# BGG Proxy — Cloudflare Worker

Proxies BGG `/thing` API requests through Cloudflare to bypass the WAF that blocks native iOS apps.

## Why this exists

BGG uses Cloudflare, which blocks requests from iOS's networking stack (NSURLSession) due to its TLS fingerprint. This worker runs server-side with a browser User-Agent, so the request goes through cleanly.

**Free tier:** 100,000 requests/day — more than enough for personal use. No credit card required.

## Deploy

You need a free Cloudflare account (cloudflare.com) and Node/npx available.

```bash
# From this directory (rollforgame/proxy/)
npx wrangler login     # opens browser to authenticate
npx wrangler deploy    # deploys and prints your worker URL
```

Your worker URL will look like: `https://bgg-proxy.<your-subdomain>.workers.dev`

## Configure the app

**Option A — Settings screen (your device only):**
Open the app → Settings → BGG Proxy → paste your worker URL → Save.

**Option B — Hardcoded for all users:**
Set `PRODUCTION_PROXY_URL` in `services/bggApi.ts`:
```ts
const PRODUCTION_PROXY_URL = 'https://bgg-proxy.yourname.workers.dev';
```
Rebuild and distribute. All users get the proxy automatically with no setup.

## After configuring

Force-sync your collection in Settings → Data → Force Sync Collection. This repopulates:
- `averageWeight` (complexity filtering)
- `playerPollData` (Not Recommended threshold filtering)
- Game descriptions and expansion links

## Security

The worker only accepts `GET` requests and only proxies paths starting with `/xmlapi2/` — it cannot be used as an open proxy for arbitrary URLs.
