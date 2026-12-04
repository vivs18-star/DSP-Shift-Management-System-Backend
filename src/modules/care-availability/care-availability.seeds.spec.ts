import { CARE_AVAILABILITY_CATEGORIES } from './care-availability.constants';
import {
  CARE_AVAILABILITY_SEEDS,
  seedCareAvailabilityOptions,
} from './care-availability.seeds';

type Row = Record<string, unknown>;

function makeRepo(existingRows: Array<{ category: string; seedKey: string }>) {
  const saved: Row[] = [];
  const builder = {
    withDeleted: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(existingRows),
  };
  const manager = {
    query: jest.fn().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn(() => builder),
    create: jest.fn((_entity: unknown, row: Row) => row),
    save: jest.fn((_entity: unknown, rows: Row[]) => {
      saved.push(...rows);
      return Promise.resolve(rows);
    }),
    recover: jest.fn(),
  };
  const repo = {
    manager: {
      transaction: jest.fn((cb: (m: typeof manager) => unknown) =>
        Promise.resolve(cb(manager)),
      ),
    },
    recover: jest.fn(),
  };
  return { repo, manager, builder, saved };
}

describe('seedCareAvailabilityOptions', () => {
  it('inserts missing seeds and does not restore a soft-deleted seed', async () => {
    // Soft-deleted rows are returned by the withDeleted query like any other.
    const { repo, manager, saved } = makeRepo([
      { category: 'CARE_EMPLOYMENT_TYPE', seedKey: 'FULL_TIME' },
    ]);

    await seedCareAvailabilityOptions(repo as never, 'org-1');

    expect(repo.recover).not.toHaveBeenCalled();
    expect(manager.recover).not.toHaveBeenCalled();
    expect(saved.some((row) => row.label === 'Full Time')).toBe(false);
    expect(saved.some((row) => row.label === 'Part Time')).toBe(true);
    expect(saved.every((row) => row.isSystem === false)).toBe(true);
    expect(saved[0]).toEqual(
      expect.objectContaining({
        metadata: expect.objectContaining({ seedKey: expect.any(String) }),
      }),
    );
  });

  it('does not re-insert a renamed seed (identity is seedKey, not label)', async () => {
    const { repo, saved } = makeRepo([
      { category: 'CARE_EMPLOYMENT_TYPE', seedKey: 'PART_TIME' },
    ]);

    await seedCareAvailabilityOptions(repo as never, 'org-1');

    expect(saved.some((row) => row.label === 'Part Time')).toBe(false);
    expect(saved.some((row) => row.label === 'Full Time')).toBe(true);
  });

  it('takes a per-org advisory lock and loads existing keys in one query', async () => {
    const { repo, manager, builder, saved } = makeRepo([]);

    await seedCareAvailabilityOptions(repo as never, 'org-1');

    expect(repo.manager.transaction).toHaveBeenCalledTimes(1);
    expect(manager.query).toHaveBeenCalledTimes(1);
    const [sql, params] = manager.query.mock.calls[0] as unknown as [
      string,
      string[],
    ];
    expect(sql).toContain('pg_advisory_xact_lock');
    expect(params).toContain('org-1');
    // Lock is taken before the existence read.
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      builder.getRawMany.mock.invocationCallOrder[0],
    );
    expect(builder.withDeleted).toHaveBeenCalledTimes(1);
    expect(builder.getRawMany).toHaveBeenCalledTimes(1);
    expect(manager.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(builder.andWhere).toHaveBeenCalledWith(
      'sc.category IN (:...categories)',
      { categories: [...CARE_AVAILABILITY_CATEGORIES] },
    );

    const total = CARE_AVAILABILITY_CATEGORIES.reduce(
      (sum, category) => sum + CARE_AVAILABILITY_SEEDS[category].length,
      0,
    );
    expect(saved).toHaveLength(total);
    expect(manager.save).toHaveBeenCalledTimes(1);
  });

  it('does not write when every seed already exists', async () => {
    const existing = CARE_AVAILABILITY_CATEGORIES.flatMap((category) =>
      CARE_AVAILABILITY_SEEDS[category].map((item) => ({
        category,
        seedKey: item.seedKey,
      })),
    );
    const { repo, manager } = makeRepo(existing);

    await seedCareAvailabilityOptions(repo as never, 'org-1');

    expect(manager.save).not.toHaveBeenCalled();
  });
});
