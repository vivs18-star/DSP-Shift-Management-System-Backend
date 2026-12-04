import {
  API_VERSION,
  LATEST_APP_VERSION,
  MIN_SUPPORTED_APP_VERSION,
  compareSemver,
  evaluateAppCompatibility,
  getAppCompatibilityPolicy,
  parseSemver,
} from '@common/constants/api-compatibility';

describe('api-compatibility', () => {
  describe('parseSemver', () => {
    it.each([
      ['1.2.3', [1, 2, 3]],
      ['v1.2.3', [1, 2, 3]],
      ['1.2', [1, 2, 0]],
      ['2', [2, 0, 0]],
      ['1.2.3-beta.1', [1, 2, 3]],
      ['1.2.3+45', [1, 2, 3]],
      [' 1.0.10 ', [1, 0, 10]],
    ])('parses %s', (input, expected) => {
      expect(parseSemver(input)).toEqual(expected);
    });

    it.each(['', 'abc', '1.x', '1.2.3.4'])('rejects %p', (input) => {
      expect(parseSemver(input)).toBeNull();
    });
  });

  describe('compareSemver', () => {
    it('compares numerically, not lexically', () => {
      expect(compareSemver('1.10.0', '1.9.0')).toBe(1);
      expect(compareSemver('1.9.0', '1.10.0')).toBe(-1);
      expect(compareSemver('1.0', '1.0.0')).toBe(0);
    });

    it('throws on invalid input', () => {
      expect(() => compareSemver('nope', '1.0.0')).toThrow('Invalid version');
    });
  });

  describe('static policy', () => {
    it('keeps the shipped constants valid and ordered', () => {
      expect(parseSemver(API_VERSION)).not.toBeNull();
      expect(
        compareSemver(LATEST_APP_VERSION, MIN_SUPPORTED_APP_VERSION),
      ).toBeGreaterThanOrEqual(0);
    });
  });

  describe('getAppCompatibilityPolicy', () => {
    it('uses the constants when no overrides are set', () => {
      expect(getAppCompatibilityPolicy({})).toEqual({
        apiVersion: API_VERSION,
        minSupportedAppVersion: MIN_SUPPORTED_APP_VERSION,
        latestAppVersion: LATEST_APP_VERSION,
      });
    });

    it('applies valid env overrides', () => {
      expect(
        getAppCompatibilityPolicy({
          MOBILE_MIN_SUPPORTED_APP_VERSION: '2.0.0',
          MOBILE_LATEST_APP_VERSION: '2.1.0',
        }),
      ).toMatchObject({
        minSupportedAppVersion: '2.0.0',
        latestAppVersion: '2.1.0',
      });
    });

    it('ignores invalid overrides', () => {
      expect(
        getAppCompatibilityPolicy({ MOBILE_MIN_SUPPORTED_APP_VERSION: 'x' }),
      ).toMatchObject({ minSupportedAppVersion: MIN_SUPPORTED_APP_VERSION });
    });

    it('never reports latest below minimum', () => {
      expect(
        getAppCompatibilityPolicy({
          MOBILE_MIN_SUPPORTED_APP_VERSION: '3.0.0',
          MOBILE_LATEST_APP_VERSION: '2.0.0',
        }),
      ).toMatchObject({
        minSupportedAppVersion: '3.0.0',
        latestAppVersion: '3.0.0',
      });
    });
  });

  describe('evaluateAppCompatibility', () => {
    const policy = {
      apiVersion: '1.4.0',
      minSupportedAppVersion: '1.2.0',
      latestAppVersion: '1.5.0',
    };

    it('requires an update below the minimum', () => {
      expect(evaluateAppCompatibility('1.1.9', policy).status).toBe(
        'update_required',
      );
    });

    it('recommends an update between minimum and latest', () => {
      expect(evaluateAppCompatibility('1.2.0', policy).status).toBe(
        'update_recommended',
      );
    });

    it('supports the latest and newer builds', () => {
      expect(evaluateAppCompatibility('1.5.0', policy).status).toBe(
        'supported',
      );
      expect(evaluateAppCompatibility('1.6.0-beta', policy).status).toBe(
        'supported',
      );
    });

    it('returns the policy with a null status when no version is given', () => {
      expect(evaluateAppCompatibility(undefined, policy)).toEqual({
        ...policy,
        appVersion: null,
        status: null,
      });
    });

    it('throws on an invalid version', () => {
      expect(() => evaluateAppCompatibility('banana', policy)).toThrow(
        'Invalid version',
      );
    });
  });
});
