import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';

/**
 * RG-MOB-02: the mobile field testing package is handed to testers as-is.
 * These checks keep it complete: every file exists, every test case is on
 * the checklist, links and KI references resolve, the online-only limitation
 * is disclosed, and no two files collide on case-insensitive file systems.
 */
const DOCS_DIR = join(__dirname, '..', 'docs');
const PACKAGE_DIR = join(DOCS_DIR, 'mobile-field-testing');

const FILES = [
  'README.md',
  'ACCESS-INSTRUCTIONS.md',
  'WORKFLOW-CHECKLIST.md',
  'TEST-CASES.md',
  'KNOWN-ISSUES.md',
  'DEFECT-REPORT-TEMPLATE.md',
  'COORDINATOR-GUIDE.md',
];

/** Files from the duplicate package (#1210) that were folded into FILES. */
const REMOVED_FILES = [
  'known-issues.md',
  'workflow-checklist.md',
  'test-cases-dsp.md',
  'test-cases-family.md',
];

const read = (file: string): string =>
  readFileSync(join(PACKAGE_DIR, file), 'utf8');

/** Collapse line wraps and blockquote markers so prose can be matched. */
const prose = (file: string): string => read(file).replace(/[\s>]+/g, ' ');

const OFFLINE_NOTICE =
  /assigned client details and emergency care plans are \*\*not yet an approved offline feature\*\*/i;

const caseIds = (text: string, prefix: string): string[] =>
  [...new Set(text.match(new RegExp(`${prefix}-\\d{2}`, 'g')) ?? [])].sort();

const packageEntries = (): string[] => readdirSync(PACKAGE_DIR);

/** Every path under `dir`, relative to it. */
const walk = (dir: string, prefix = ''): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory()
      ? [rel, ...walk(join(dir, entry.name), rel)]
      : [rel];
  });

describe('mobile field testing package (RG-MOB-02)', () => {
  it.each(FILES)('%s exists', (file) => {
    expect(packageEntries()).toContain(file);
  });

  it('holds exactly one copy of the package', () => {
    const entries = packageEntries();
    for (const file of REMOVED_FILES) {
      expect(entries).not.toContain(file);
    }
    expect([...entries].sort()).toEqual([...FILES].sort());
  });

  it('has no two paths under docs/ that are equal ignoring case', () => {
    const seen = new Map<string, string>();
    const collisions: string[] = [];
    for (const path of walk(DOCS_DIR)) {
      const key = path.toLowerCase();
      const other = seen.get(key);
      if (other) {
        collisions.push(`${other} <-> ${path}`);
      } else {
        seen.set(key, path);
      }
    }
    expect(collisions).toEqual([]);
  });

  it.each([
    'README.md',
    'WORKFLOW-CHECKLIST.md',
    'TEST-CASES.md',
    'KNOWN-ISSUES.md',
  ])('%s discloses the online-only limitation', (file) => {
    expect(prose(file)).toMatch(OFFLINE_NOTICE);
  });

  it('known-issues register lists the offline limitation and mobile defects', () => {
    const text = read('KNOWN-ISSUES.md');
    expect(text).toMatch(/\| KI-001 \| Offline/);
    expect(text).toMatch(/## Register/);
    expect(text).toMatch(/## Fixed before this round/);
    const ids = text.match(/^\| KI-\d{3} \|/gm) ?? [];
    expect(ids.length).toBeGreaterThanOrEqual(5);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(FILES)('every KI reference in %s is in the register', (file) => {
    const register = new Set(
      (read('KNOWN-ISSUES.md').match(/^\| (KI-\d{3}) \|/gm) ?? []).map((row) =>
        row.slice(2, 8),
      ),
    );
    const text = read(file);
    for (const ref of text.match(/KI-\d{3}/g) ?? []) {
      expect(register).toContain(ref);
    }
    // Old two-digit IDs from the removed duplicate register must not linger.
    expect(text).not.toMatch(/KI-\d{2}(?!\d)/);
  });

  it.each(['COM', 'DSP', 'FAM'])(
    'every %s case in TEST-CASES.md is on the workflow checklist',
    (prefix) => {
      const cases = read('TEST-CASES.md');
      const defined = caseIds(cases, prefix);
      expect(defined.length).toBeGreaterThan(0);
      const checklist = caseIds(read('WORKFLOW-CHECKLIST.md'), prefix);
      expect(checklist).toEqual(defined);
      for (const id of defined) {
        expect(cases).toMatch(new RegExp(`### ${id} — `));
      }
    },
  );

  it('DSP cases cover the agreed shift workflow', () => {
    const text = read('TEST-CASES.md');
    for (const step of [
      'Install and open the app',
      'Sign in',
      'assigned client',
      'scheduled',
      'Clock in',
      'care plan checklist',
      'emergency plan',
      'Clock out',
      'Submit the shift',
    ]) {
      expect(text).toContain(step);
    }
  });

  it('Family cases cover the agreed portal workflow', () => {
    const text = read('TEST-CASES.md');
    for (const step of [
      'Sign in',
      'Current shift',
      'Previous shifts',
      'Freeform shift note',
      'Report an issue',
      'Monthly hours',
      'Chat with the DSP or coordinator',
    ]) {
      expect(text).toContain(step);
    }
  });

  it('README gives testers access instructions', () => {
    const text = read('README.md');
    expect(text).toMatch(/## 2\. Your access details/);
    expect(text).toMatch(/## 3\. Install the app/);
    expect(text).toMatch(/## 6\. How to report a problem/);
  });

  it.each(FILES)('%s holds no real credentials', (file) => {
    expect(read(file)).not.toMatch(/SuperAdmin@123|Admin@123|DSP@1234/);
  });

  it.each(FILES)('relative links in %s resolve', (file) => {
    const entries = packageEntries();
    const links = [...read(file).matchAll(/\]\(\.\/([^)#]+)(#[^)]*)?\)/g)];
    for (const [, target] of links) {
      // Exact-case match, so a link only works on case-insensitive disks fails.
      expect(entries).toContain(target);
    }
  });

  it('root README links only the kept package files', () => {
    const text = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
    const links = [
      ...text.matchAll(/\]\(\.?\/?docs\/mobile-field-testing\/([^)#]*)/g),
    ].map(([, target]) => target);
    expect(links.length).toBeGreaterThan(0);
    for (const target of links) {
      if (target) expect(FILES).toContain(target);
    }
    expect(existsSync(join(PACKAGE_DIR, 'README.md'))).toBe(true);
  });
});
