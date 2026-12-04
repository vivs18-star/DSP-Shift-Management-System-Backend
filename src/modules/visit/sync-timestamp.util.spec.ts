import { BadRequestException } from '@nestjs/common';
import { parseSyncTimestamp } from './sync-timestamp.util';

describe('parseSyncTimestamp (LOW-BUG-03)', () => {
  it('parses unix seconds', () => {
    expect(parseSyncTimestamp('1700000000').toISOString()).toBe(
      new Date(1700000000 * 1000).toISOString(),
    );
  });

  it('accepts zero (full sync)', () => {
    expect(parseSyncTimestamp('0').getTime()).toBe(0);
  });

  it.each(['abc', '', '   ', 'NaN', 'Infinity', '1e400'])(
    'rejects %p with a 400',
    (value) => {
      expect(() => parseSyncTimestamp(value)).toThrow(BadRequestException);
    },
  );

  it('rejects a value outside the Date range', () => {
    expect(() => parseSyncTimestamp('9e15')).toThrow(BadRequestException);
  });
});
