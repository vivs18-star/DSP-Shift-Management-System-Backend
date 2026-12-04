import { DataSource } from 'typeorm';
import { ADVISORY_LOCK_KEYS, withAdvisoryLock } from './advisory-lock.util';

type Runner = {
  connect: jest.Mock;
  query: jest.Mock;
  release: jest.Mock;
};

function makeDataSource(locked: boolean) {
  const runner: Runner = {
    connect: jest.fn().mockResolvedValue(undefined),
    query: jest.fn().mockImplementation((sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) {
        return Promise.resolve([{ locked }]);
      }
      return Promise.resolve([{ pg_advisory_unlock: true }]);
    }),
    release: jest.fn().mockResolvedValue(undefined),
  };
  const createQueryRunner = jest.fn().mockReturnValue(runner);
  const dataSource = { createQueryRunner } as unknown as DataSource;
  return { dataSource, runner, createQueryRunner };
}

const unlockCalls = (runner: Runner): unknown[] =>
  (runner.query.mock.calls as Array<[string]>).filter(([sql]) =>
    sql.includes('pg_advisory_unlock'),
  );

const KEY = ADVISORY_LOCK_KEYS.SHIFT_ALERTS;

describe('withAdvisoryLock', () => {
  it('runs the job and releases the lock when it wins', async () => {
    const { dataSource, runner } = makeDataSource(true);
    const job = jest.fn().mockResolvedValue(undefined);

    await expect(withAdvisoryLock(dataSource, KEY, job)).resolves.toBe(true);

    expect(job).toHaveBeenCalledTimes(1);
    expect(unlockCalls(runner)).toHaveLength(1);
    expect(runner.release).toHaveBeenCalledTimes(1);
  });

  it('skips the job without unlocking when a peer holds the lock', async () => {
    const { dataSource, runner } = makeDataSource(false);
    const job = jest.fn().mockResolvedValue(undefined);

    await expect(withAdvisoryLock(dataSource, KEY, job)).resolves.toBe(false);

    expect(job).not.toHaveBeenCalled();
    // Unlocking a lock we never took would release the peer's lock.
    expect(unlockCalls(runner)).toHaveLength(0);
    expect(runner.release).toHaveBeenCalledTimes(1);
  });

  it('releases the lock and the connection when the job throws', async () => {
    const { dataSource, runner } = makeDataSource(true);
    const job = jest.fn().mockRejectedValue(new Error('job blew up'));

    await expect(withAdvisoryLock(dataSource, KEY, job)).rejects.toThrow(
      'job blew up',
    );

    expect(unlockCalls(runner)).toHaveLength(1);
    expect(runner.release).toHaveBeenCalledTimes(1);
  });

  it('locks and unlocks on the same dedicated connection', async () => {
    const { dataSource, runner, createQueryRunner } = makeDataSource(true);

    await withAdvisoryLock(dataSource, KEY, async () => {});

    expect(createQueryRunner).toHaveBeenCalledTimes(1);
    expect(runner.connect).toHaveBeenCalledTimes(1);
    for (const [, params] of runner.query.mock.calls as Array<
      [string, unknown]
    >) {
      expect(params).toEqual([KEY]);
    }
  });
});

describe('ADVISORY_LOCK_KEYS', () => {
  it('assigns every job a distinct key', () => {
    const values = Object.values(ADVISORY_LOCK_KEYS);
    expect(new Set(values).size).toBe(values.length);
  });

  it('covers the jobs that write data from a second container', () => {
    expect(ADVISORY_LOCK_KEYS.STUCK_HOURS_RECONCILE).toEqual(
      expect.any(Number),
    );
    expect(ADVISORY_LOCK_KEYS.WORKFLOW_DUE_JOBS).toEqual(expect.any(Number));
    expect(ADVISORY_LOCK_KEYS.WEEKLY_PERMISSION_REPORT).toEqual(
      expect.any(Number),
    );
    expect(ADVISORY_LOCK_KEYS.TAG_PURGE).toEqual(expect.any(Number));
    expect(ADVISORY_LOCK_KEYS.CHECKLIST_JOB_SWEEP).toEqual(expect.any(Number));
    expect(ADVISORY_LOCK_KEYS.CHECKLIST_JOB_PURGE).toEqual(expect.any(Number));
  });
});
