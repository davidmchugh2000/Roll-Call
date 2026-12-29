import fs from 'fs';
import path from 'path';

// Importing from a package's front door ships every font in it (53 files, 6.6 MB
// for the five the app uses), so each icon set and weight is imported on its own.
const WHOLE_FAMILY = /['"](@expo\/vector-icons|@expo-google-fonts\/[a-z0-9-]+)['"]/;

const root = path.join(__dirname, '..');
const DIRS = ['app', 'components', 'hooks', 'services', 'stores', 'theme'];

const sources = (dir: string): string[] =>
  fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return sources(rel);
    return /\.[jt]sx?$/.test(e.name) ? [rel] : [];
  });

describe('font imports', () => {
  it('never pull in a whole font family', () => {
    const files = DIRS.flatMap(sources);
    expect(files).toContain(path.join('app', '_layout.tsx'));
    expect(files.filter((f) => WHOLE_FAMILY.test(fs.readFileSync(path.join(root, f), 'utf8')))).toEqual([]);
  });
});
