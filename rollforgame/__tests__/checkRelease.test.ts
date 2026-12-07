/**
 * scripts/check-release.js (`npm run check-release`): the privacy policy URL
 * must be a real https URL before an App Store submission (review finding H5).
 * These tests pass whether or not the URL is set yet; the script is the gate.
 */
import fs from 'fs';
import path from 'path';
import { PRIVACY_POLICY_URL } from '@/services/links';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { readPrivacyUrl, privacyUrlProblem, releaseProblems } = require('../scripts/check-release') as {
  readPrivacyUrl: (source: string) => string | null | undefined;
  privacyUrlProblem: (url: string | null | undefined) => string | null;
  releaseProblems: () => string[];
};

describe('check-release: privacy policy URL', () => {
  it('reads the same value the app uses from services/links.ts', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'services', 'links.ts'), 'utf8');
    expect(readPrivacyUrl(source)).toBe(PRIVACY_POLICY_URL);
  });

  it('reads null, single- and double-quoted values', () => {
    expect(readPrivacyUrl('export const PRIVACY_POLICY_URL: string | null = null;')).toBeNull();
    expect(readPrivacyUrl("export const PRIVACY_POLICY_URL: string | null = 'https://a.app/p';")).toBe('https://a.app/p');
    expect(readPrivacyUrl('export const PRIVACY_POLICY_URL = "https://a.app/p";')).toBe('https://a.app/p');
    expect(readPrivacyUrl('export const OTHER = 1;')).toBeUndefined();
  });

  it('blocks a missing, empty, non-https or placeholder URL', () => {
    expect(privacyUrlProblem(null)).toMatch(/not set/);
    expect(privacyUrlProblem('')).toMatch(/not set/);
    expect(privacyUrlProblem(undefined)).toMatch(/could not be read/);
    expect(privacyUrlProblem('http://rollforgame.app/privacy')).toMatch(/https/);
    expect(privacyUrlProblem('https://example.com/roll-for-game/privacy-policy-PLACEHOLDER')).toMatch(/placeholder/);
    expect(privacyUrlProblem('https://rollforgame.app/privacy')).toBeNull();
  });

  it('reports the current state: blocked exactly while the URL is unset', () => {
    const problems = releaseProblems();
    if (PRIVACY_POLICY_URL) expect(problems).toEqual([]);
    else expect(problems).toEqual(['PRIVACY_POLICY_URL is not set (services/links.ts)']);
  });
});
