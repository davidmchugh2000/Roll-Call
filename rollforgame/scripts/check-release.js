#!/usr/bin/env node
// Release checks that must pass before an App Store submission.
//   npm run check-release      (exits 1 and lists what is missing)
// Today: the privacy policy URL in services/links.ts must be a real https URL.
const fs = require('fs');
const path = require('path');

const LINKS = path.join(__dirname, '..', 'services', 'links.ts');

/** The value of PRIVACY_POLICY_URL in links.ts source: a string, null, or undefined when it can't be read. */
function readPrivacyUrl(source) {
  const m = /export const PRIVACY_POLICY_URL\b[^=]*=\s*(null|'([^']*)'|"([^"]*)")\s*;/.exec(source);
  if (!m) return undefined;
  if (m[1] === 'null') return null;
  return m[2] ?? m[3];
}

/** Why the URL is not ready for release, or null when it is. */
function privacyUrlProblem(url) {
  if (url === undefined) return 'PRIVACY_POLICY_URL could not be read from services/links.ts';
  if (!url) return 'PRIVACY_POLICY_URL is not set (services/links.ts)';
  if (!/^https:\/\/[^\s/]+\.[^\s/]+/.test(url)) return `PRIVACY_POLICY_URL is not an https URL: ${url}`;
  if (/example\.(com|org|net)|placeholder|localhost/i.test(url)) return `PRIVACY_POLICY_URL looks like a placeholder: ${url}`;
  return null;
}

function releaseProblems() {
  const problems = [];
  const privacy = privacyUrlProblem(readPrivacyUrl(fs.readFileSync(LINKS, 'utf8')));
  if (privacy) problems.push(privacy);
  return problems;
}

module.exports = { readPrivacyUrl, privacyUrlProblem, releaseProblems };

if (require.main === module) {
  const problems = releaseProblems();
  if (problems.length) {
    console.error('Not ready for release:');
    for (const p of problems) console.error(`- ${p}`);
    process.exit(1);
  }
  console.log('Release checks passed.');
}
