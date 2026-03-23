/**
 * Cloudflare Worker — BGG API proxy
 *
 * Proxies /xmlapi2 requests to BGG using a browser User-Agent to bypass the
 * Cloudflare WAF that blocks React Native's NSURLSession TLS fingerprint, and
 * adds the BGG Bearer token required for XML API access.
 *
 * BGG requires applications to register at boardgamegeek.com/applications and
 * use an Authorization: Bearer <token> header for all XML API requests.
 *
 * Store your BGG token as a Worker secret:
 *   npx wrangler secret put BGG_TOKEN
 *
 * Deploy: see wrangler.toml / README in this directory.
 */

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export default {
  async fetch(request, env) {
    if (request.method !== 'GET') {
      return new Response('Method not allowed', { status: 405 });
    }

    const url = new URL(request.url);

    // Restrict to BGG API paths to prevent open-proxy abuse
    if (!url.pathname.startsWith('/xmlapi2/')) {
      return new Response('Not found', { status: 404 });
    }

    const bggToken = env.BGG_TOKEN ?? '';
    if (!bggToken) {
      return new Response('BGG_TOKEN secret not configured on worker', { status: 503 });
    }

    const bggUrl = `https://boardgamegeek.com${url.pathname}${url.search}`;

    let response;
    try {
      response = await fetch(bggUrl, {
        headers: {
          'Authorization': `Bearer ${bggToken}`,
          'User-Agent': UA,
          'Accept': 'text/xml,application/xml,application/xhtml+xml,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Referer': 'https://boardgamegeek.com/',
        },
      });
    } catch (err) {
      return new Response(`Upstream fetch failed: ${err.message}`, { status: 502 });
    }

    const body = await response.arrayBuffer();

    return new Response(body, {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('Content-Type') ?? 'text/xml',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=300',
      },
    });
  },
};
