// Items as seen live on boardgameprices.com (Dec 2026): real item ids, names,
// `versions` and external_ids. Offers are trimmed to one or two each; the
// Brass prices are the live ones, the others are made up unless noted.
import type { RawItem, RawOffer } from '@/services/prices';

let n = 0;
export const offer = (price: number, extra: Partial<RawOffer> = {}): RawOffer => ({
  link: `https://boardgameprices.com/item/go?source=A&storeitemid=${9_000_000 + ++n}`,
  price,
  product: price,
  shipping: 0,
  discount: null,
  fee: 0,
  stock: 'Y',
  shipping_known: true,
  country: 'US',
  ...extra,
});

export const item = (
  id: number,
  name: string,
  versions: RawItem['versions'],
  external_id: string | null,
  prices: RawOffer[] = []
): RawItem => ({
  id,
  name,
  url: `https://boardgameprices.com/item/show/${id}/x`,
  thumbnail: '',
  versions,
  external_id,
  prices,
});

export const response = (items: RawItem[]) => ({
  currency: 'USD',
  sitename: 'BoardGamePrices.com',
  url: 'https://boardgameprices.com',
  logo: 'https://boardgameprices.com/img/meeple-logo-US.png',
  items,
});

export const brassItems = () => [
  item(25329, 'Brass: Birmingham', { lang: ['GB'] }, '224517', [offer(63.2), offer(71.5)]),
  item(26001, 'Brass: Birmingham', { lang: ['DE'] }, '224517', [offer(49, { country: 'DE' })]),
  item(26623, 'Brass: Birmingham', ['Deluxe'], '224517', [offer(176.44, { product: 106.93, shipping: '69.51' })]),
];

export const everdellItems = () => [
  item(23597, 'Everdell', { lang: ['GB'] }, '199792', [offer(55)]),
  item(163840, 'Everdell: Essential Edition', { lang: ['GB'] }, '199792', [offer(35)]),
  item(127517, 'Everdell: Essentials Edition', { lang: ['GB'] }, '199792', [offer(32)]),
];

/** A search result: no offers and no BGG id. */
export const hit = (id: number, name: string, versions: unknown = { lang: ['GB'] }) => ({ id, name, version: '', versions });
export const search = (items: unknown[]) => ({ items, count: '50', pages: 3, per_page: 20 });

export const castlesSearch = () =>
  search([
    hit(619, 'The Castles of Burgundy'),
    hit(41782, 'The Castles of Burgundy', { version: ['2019'], lang: ['DE', 'ES', 'FR', 'GB', 'IT'] }),
    hit(44358, 'The Castles of Burgundy: Special Edition'),
    hit(52613, 'The Castles of Burgundy: Limited Edition'),
    hit(136119, 'The Castles of Burgundy: 20th Anniversary Edition'),
    hit(50001, 'The Castles of Burgundy: The Dice Game'),
    hit(50002, 'The Castles of Burgundy - Special Edition: 3D Terrain Pack'),
    hit(50003, 'Folded Space: Castles of Burgundy (FS-COBv2)', []),
    hit(50004, 'Laserox: Burgundy Organizer (LCOB)', []),
    hit(50005, 'Les Châteaux de Bourgogne - Special Edition', { lang: ['FR'] }),
    hit(50006, 'The Castles of Burgundy Special Edition', { lang: ['NL'] }),
  ]);

export const castlesItems = () => [
  item(619, 'The Castles of Burgundy', { lang: ['GB'] }, '84876', [offer(40)]),
  item(41782, 'The Castles of Burgundy', { version: ['2019'], lang: ['DE', 'ES', 'FR', 'GB', 'IT'] }, '271320', [offer(45)]),
  item(44358, 'The Castles of Burgundy: Special Edition', { lang: ['GB'] }, '363622', [offer(150)]),
  item(52613, 'The Castles of Burgundy: Limited Edition', { lang: ['GB'] }, '363622', [offer(210)]),
  item(136119, 'The Castles of Burgundy: 20th Anniversary Edition', { lang: ['GB'] }, null, []),
];
