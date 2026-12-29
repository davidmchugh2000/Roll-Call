import type { RawPriceResponse } from '@/services/prices';

// Trimmed from a live https://boardgameprices.com/api/info?eid=13,174430
// &currency=USD&destination=US response (Dec 2026): same field names and
// value types (shipping as a string when charged, 0 when free; external_id
// as a string; versions as {"lang": [...]}). Real item and store-item ids.
const go = (id: number) => `https://boardgameprices.com/item/go?source=A&storeitemid=${id}`;
const utm = '?utm_source=site_rollforgame&utm_medium=cmsplugin&utm_content=getprice&utm_campaign=wpplugin';

export const rawPrices: RawPriceResponse = {
  currency: 'USD',
  sitename: 'BoardGamePrices.com',
  url: 'https://boardgameprices.com',
  logo: 'https://boardgameprices.com/img/meeple-logo-US.png',
  items: [
    {
      id: 949,
      name: 'Catan',
      url: `https://boardgameprices.com/item/show/949/catan${utm}`,
      image: 'https://d2qg6c07ydxh2f.cloudfront.net/items/49/img_949_MAIN.png',
      thumbnail: 'https://d2qg6c07ydxh2f.cloudfront.net/items/49/img_949_THUMBNAIL.png',
      versions: { lang: ['GB'] },
      external_id: '13',
      prices: [
        { link: go(6246086), price: 44.99, product: 39.99, shipping: '5.00', discount: null, fee: 0, stock: 'Y', shipping_known: true, country: 'US' },
        { link: go(7090137), price: 50.89, product: 43.99, shipping: '6.90', discount: null, fee: 0, stock: 'Y', shipping_known: true, country: 'US' },
        { link: go(6188557), price: 39.99, product: 39.99, shipping: 0, discount: null, fee: 0, stock: 'Y', shipping_known: false, country: 'US' },
        { link: go(6457121), price: 49.99, product: 49.99, shipping: 0, discount: null, fee: 0, stock: '?', shipping_known: false, country: 'US' },
        { link: go(151703), price: 33.6, product: 33.6, shipping: 0, discount: null, fee: 0, stock: 'N', shipping_known: false, country: 'US' },
        { link: go(6719496), price: 50.51, product: 50.51, shipping: 0, discount: null, fee: 0, stock: 'Y', shipping_known: false, country: 'CA' },
      ],
    },
    {
      id: 9608,
      name: 'Die Siedler von Catan',
      url: `https://boardgameprices.com/item/show/9608/die-siedler-von-catan${utm}`,
      image: 'https://d2qg6c07ydxh2f.cloudfront.net/items/8/img_9608_MAIN.png',
      thumbnail: 'https://d2qg6c07ydxh2f.cloudfront.net/items/8/img_9608_THUMBNAIL.png',
      versions: { lang: ['DE'] },
      external_id: '13',
      prices: [
        { link: go(5000001), price: 29.5, product: 24.5, shipping: '5.00', discount: null, fee: 0, stock: 'Y', shipping_known: true, country: 'DE' },
      ],
    },
    {
      id: 9610,
      name: 'Settlers fra Catan',
      url: `https://boardgameprices.com/item/show/9610/settlers-fra-catan${utm}`,
      image: 'https://d2qg6c07ydxh2f.cloudfront.net/items/10/img_9610_MAIN.png',
      thumbnail: 'https://d2qg6c07ydxh2f.cloudfront.net/items/10/img_9610_THUMBNAIL.png',
      versions: { lang: ['DK'] },
      external_id: '13',
      prices: [],
    },
    {
      id: 19450,
      name: 'Gloomhaven (1st edition)',
      url: `https://boardgameprices.com/item/show/19450/gloomhaven-1st-edition${utm}`,
      image: 'https://d2qg6c07ydxh2f.cloudfront.net/items/50/img_19450_MAIN.png',
      thumbnail: 'https://d2qg6c07ydxh2f.cloudfront.net/items/50/img_19450_THUMBNAIL.png',
      versions: { lang: ['GB'] },
      external_id: '174430',
      prices: [
        { link: go(4082053), price: 313.08, product: 246.25, shipping: '66.83', discount: null, fee: 0, stock: 'P', shipping_known: true, country: 'CH' },
      ],
    },
  ],
};
