import {
  DB_CONNECTION_TIMEOUT_MILLIS,
  DB_IDLE_TIMEOUT_MILLIS,
  DEFAULT_DB_POOL_SIZE,
  resolveDbPoolSize,
} from './db-pool.config';

describe('resolveDbPoolSize (#1301)', () => {
  it('defaults to 10 connections per task when DB_POOL_SIZE is unset', () => {
    expect(DEFAULT_DB_POOL_SIZE).toBe(10);
    expect(resolveDbPoolSize({})).toBe(10);
  });

  it('uses DB_POOL_SIZE when it is set', () => {
    expect(resolveDbPoolSize({ DB_POOL_SIZE: '20' })).toBe(20);
    expect(resolveDbPoolSize({ DB_POOL_SIZE: ' 25 ' })).toBe(25);
  });

  it('falls back to the default for empty, invalid or non-positive values', () => {
    for (const DB_POOL_SIZE of ['', '   ', 'abc', '0', '-5']) {
      expect(resolveDbPoolSize({ DB_POOL_SIZE })).toBe(10);
    }
  });

  it('reads process.env by default', () => {
    const original = process.env.DB_POOL_SIZE;
    try {
      delete process.env.DB_POOL_SIZE;
      expect(resolveDbPoolSize()).toBe(10);
      process.env.DB_POOL_SIZE = '30';
      expect(resolveDbPoolSize()).toBe(30);
    } finally {
      if (original === undefined) delete process.env.DB_POOL_SIZE;
      else process.env.DB_POOL_SIZE = original;
    }
  });

  it('keeps idle connections released after 10 s', () => {
    expect(DB_CONNECTION_TIMEOUT_MILLIS).toBe(10000);
    expect(DB_IDLE_TIMEOUT_MILLIS).toBe(10000);
  });
});
