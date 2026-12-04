import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * #1282: the pre-release database backup. The workflow under .github/ is
 * added by an admin from docs/releases/DATABASE-BACKUP.md; these checks keep
 * the script it runs and that documented workflow in step.
 */
const ROOT = join(__dirname, '..');
const SCRIPT = join(ROOT, 'scripts', 'infra', 'db-backup.sh');
const LIB = join(ROOT, 'scripts', 'infra', 'lib.sh');
const DOC = join(ROOT, 'docs', 'releases', 'DATABASE-BACKUP.md');

describe('pre-release database backup', () => {
  it('ships the backup script and its documentation', () => {
    expect(existsSync(SCRIPT)).toBe(true);
    expect(existsSync(DOC)).toBe(true);
  });

  it('backs up the live production instance by default', () => {
    const script = readFileSync(SCRIPT, 'utf8');
    const lib = readFileSync(LIB, 'utf8');
    expect(script).toContain('STAGE="${1:-production}"');
    expect(lib).toMatch(
      /RG_DB_INSTANCE="\$\{RG_PROD_DB_INSTANCE:-rivergrand-db\}"/,
    );
  });

  it('fails the run when the snapshot does not become available', () => {
    const script = readFileSync(SCRIPT, 'utf8');
    expect(readFileSync(LIB, 'utf8')).toContain('set -euo pipefail');
    expect(script).toContain('aws rds create-db-snapshot');
    expect(script).toContain('aws rds wait db-snapshot-available');
    expect(script).toMatch(/\[ "\$\{FINAL_STATUS\}" = "available" \]/);
  });

  it('documents a manual-only workflow that runs the script', () => {
    const doc = readFileSync(DOC, 'utf8');
    const yaml = doc.match(/```yaml\n([\s\S]*?)```/)?.[1] ?? '';
    expect(yaml).toContain('workflow_dispatch:');
    expect(yaml).not.toMatch(/^\s*(push|schedule|pull_request):/m);
    expect(yaml).toContain('bash scripts/infra/db-backup.sh');
    expect(doc).toContain('"backup": { "kind": "workflow", "workflow": "backup.yml" }');
  });
});
