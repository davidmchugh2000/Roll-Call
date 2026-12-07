import React from 'react';
import { DealsSection } from '@/components/DealsSection';
import { getPrices, parsePriceResponse, PricesError, type PriceInfo } from '@/services/prices';
import { rawPrices } from './helpers/pricesFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/prices', () => ({
  ...jest.requireActual('@/services/prices'),
  getPrices: jest.fn(),
}));
const getPricesMock = getPrices as jest.MockedFunction<typeof getPrices>;

// react-test-renderer comes with jest-expo and has no bundled types.
type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const info = parsePriceResponse(rawPrices, '13');
const empty: PriceInfo = { ...info, items: [] };
const HOUR = 60 * 60 * 1000;

/** All text on screen, joined. */
function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}

/** Calls onPress of the innermost pressable whose text includes `label`. */
function pressByText(tree: ReactTestRenderer, label: string) {
  const text = (n: ReactTestInstance | string): string =>
    typeof n === 'string' ? n : n.children.map(text).join('');
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).includes(label));
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  hits[hits.length - 1].props.onPress();
}

async function render(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<DealsSection bggId="13" />);
  });
  return tree;
}

describe('DealsSection states', () => {
  beforeEach(() => getPricesMock.mockReset());

  it('shows a spinner while loading', async () => {
    getPricesMock.mockReturnValue(new Promise(() => undefined));
    const text = textOf(await render());
    expect(text).toContain('Deals');
    expect(text).not.toContain('Retry');
  });

  it('shows prices when loaded', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
    const text = textOf(await render());
    expect(text).toContain('$44.99');
    expect(text).not.toContain("couldn't refresh");
    expect(text).not.toContain('No deals found');
  });

  it('shows an error with Retry, and retries', async () => {
    getPricesMock.mockRejectedValueOnce(new PricesError('x', 'network'));
    const tree = await render();
    expect(textOf(tree)).toContain("Couldn't load prices");
    expect(textOf(tree)).toContain('Retry');
    getPricesMock.mockResolvedValueOnce({ value: info, savedAt: Date.now(), stale: false });
    await act(async () => pressByText(tree, 'Retry'));
    expect(textOf(tree)).toContain('$44.99');
  });

  it('says so when the answer was not usable', async () => {
    getPricesMock.mockRejectedValue(new PricesError('x', 'format'));
    expect(textOf(await render())).toContain("didn't give us usable prices");
  });

  it('shows "No deals found in <region>" for an empty result', async () => {
    getPricesMock.mockResolvedValue({ value: empty, savedAt: Date.now(), stale: false });
    expect(textOf(await render())).toMatch(/No deals found in (the US|the UK|Europe|Denmark|Sweden)\./);
  });

  it('shows how old stale prices are', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now() - 5 * HOUR, stale: true });
    const text = textOf(await render());
    expect(text).toContain("Prices from 5 h ago, couldn't refresh.");
    expect(text).toContain('$44.99');
  });
});

describe('DealsSection logo', () => {
  beforeEach(() => getPricesMock.mockReset());
  const logoImages = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => typeof n.props.source?.uri === 'string' && n.props.source.uri.includes('logo'));

  it('shows a png logo as an image', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
    const tree = await render();
    expect(logoImages(tree).length).toBeGreaterThan(0);
  });

  it('shows the site name as text for an svg logo, which Image cannot draw', async () => {
    const svg = { ...info, logo: 'https://boardgameprices.com/img/logo.svg?v=2', sitename: 'BoardGamePrices' };
    getPricesMock.mockResolvedValue({ value: svg, savedAt: Date.now(), stale: false });
    const tree = await render();
    expect(logoImages(tree)).toHaveLength(0);
    expect(textOf(tree)).toContain('BoardGamePrices');
  });
});
