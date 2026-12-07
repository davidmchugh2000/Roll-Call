import { buildCollection } from '@/services/collectionMerge';
import { game } from './helpers/fixtures';

const none = { enabledStates: {}, blacklistedIds: [], removedIds: [], manualAdds: {} };

describe('buildCollection', () => {
  it('drops blacklisted and removed games', () => {
    const out = buildCollection([game('1'), game('2'), game('3')], { ...none, blacklistedIds: ['1'], removedIds: ['3'] });
    expect(out.map((g) => g.bggId)).toEqual(['2']);
  });

  it('appends manual adds not already in the BGG list', () => {
    const out = buildCollection([game('1')], { ...none, manualAdds: { '1': game('1', { title: 'dup' }), '9': game('9') } });
    expect(out.map((g) => g.bggId)).toEqual(['1', '9']);
    expect(out[0].title).toBe('Game 1');
  });

  it('applies saved toggles', () => {
    const out = buildCollection([game('1')], { ...none, enabledStates: { '1': false } });
    expect(out[0].enabled).toBe(false);
  });

  it('de-duplicates two owned copies of the same game', () => {
    expect(buildCollection([game('1'), game('1')], none)).toHaveLength(1);
  });
});
