import { safeCompareSecret } from './safe-compare.util';

describe('safeCompareSecret', () => {
  it('matches identical secrets', () => {
    expect(safeCompareSecret('s3cret-key', 's3cret-key')).toBe(true);
  });

  it('rejects different secrets, including different lengths', () => {
    expect(safeCompareSecret('s3cret-key', 's3cret-kez')).toBe(false);
    expect(safeCompareSecret('short', 's3cret-key')).toBe(false);
  });

  it('never matches empty values', () => {
    expect(safeCompareSecret('', '')).toBe(false);
    expect(safeCompareSecret(undefined, 'x')).toBe(false);
    expect(safeCompareSecret('x', null)).toBe(false);
  });
});
