import { AddStructuredCarePlanTiming1792600000000 } from '../../database/migrations/1792600000000-add-structured-care-plan-timing';

// Kept outside src/database/migrations: TypeORM loads every *.ts file there
// as a migration when run through ts-node.

function recordingRunner() {
  const queries: string[] = [];
  const queryRunner = {
    query: jest.fn((sql: string) => {
      queries.push(sql);
      return Promise.resolve([]);
    }),
  };
  return { queries, queryRunner };
}

describe('AddStructuredCarePlanTiming1792600000000 migration (#1271)', () => {
  it('adds the timing columns idempotently', async () => {
    const { queries, queryRunner } = recordingRunner();
    await new AddStructuredCarePlanTiming1792600000000().up(
      queryRunner as never,
    );
    const sql = queries.join('\n');
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "interval_days" INT NULL/);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "day_of_week" SMALLINT NULL/);
  });

  it('adds the CHECK constraint once, scoped to the table, without scanning existing rows', async () => {
    const { queries, queryRunner } = recordingRunner();
    await new AddStructuredCarePlanTiming1792600000000().up(
      queryRunner as never,
    );
    const constraintSql = queries.find((q) =>
      q.includes('shift_care_plan_items_timing_params_chk'),
    );
    expect(constraintSql).toBeDefined();
    expect(constraintSql).toMatch(/IF NOT EXISTS \(/);
    expect(constraintSql).toContain(
      "conrelid = 'shift_care_plan_items'::regclass",
    );
    expect(constraintSql).toMatch(/\)\s*NOT VALID;/);
  });

  it('reverts with IF EXISTS guards', async () => {
    const { queries, queryRunner } = recordingRunner();
    await new AddStructuredCarePlanTiming1792600000000().down(
      queryRunner as never,
    );
    const sql = queries.join('\n');
    expect(sql).toContain(
      'DROP CONSTRAINT IF EXISTS "shift_care_plan_items_timing_params_chk"',
    );
    expect(sql).toContain('DROP COLUMN IF EXISTS "day_of_week"');
    expect(sql).toContain('DROP COLUMN IF EXISTS "interval_days"');
  });
});
