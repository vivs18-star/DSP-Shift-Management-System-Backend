import {
  DEFAULT_PRIVACY_POLICY_URL,
  resolvePrivacyPolicyUrl,
} from '@config/app.config';
import { PublicAppConfigController } from './public-app-config.controller';

describe('privacy policy URL', () => {
  const original = process.env.PRIVACY_POLICY_URL;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.PRIVACY_POLICY_URL;
    } else {
      process.env.PRIVACY_POLICY_URL = original;
    }
  });

  it('defaults to the UnityDSP privacy page', () => {
    expect(resolvePrivacyPolicyUrl(undefined)).toBe(DEFAULT_PRIVACY_POLICY_URL);
    expect(resolvePrivacyPolicyUrl('  ')).toBe(DEFAULT_PRIVACY_POLICY_URL);
    expect(resolvePrivacyPolicyUrl('javascript:alert(1)')).toBe(
      DEFAULT_PRIVACY_POLICY_URL,
    );
  });

  it('uses a configured absolute URL', () => {
    expect(resolvePrivacyPolicyUrl(' https://example.org/privacy ')).toBe(
      'https://example.org/privacy',
    );
  });

  it('is served by the unauthenticated public app-config endpoint', () => {
    process.env.PRIVACY_POLICY_URL = 'https://unitydsp.org/privacy';
    const controller = new PublicAppConfigController();

    expect(controller.getPublicConfig()).toEqual({
      data: { privacyPolicyUrl: 'https://unitydsp.org/privacy' },
      message: 'Public app config',
    });
  });
});
