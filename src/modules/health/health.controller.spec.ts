import { BadRequestException } from '@nestjs/common';
import { HealthController } from './health.controller';
import { API_VERSION } from '@common/constants/api-compatibility';

describe('HealthController', () => {
  const env = { ...process.env };
  let controller: HealthController;

  beforeEach(() => {
    delete process.env.MOBILE_MIN_SUPPORTED_APP_VERSION;
    delete process.env.MOBILE_LATEST_APP_VERSION;
    controller = new HealthController();
  });

  afterEach(() => {
    process.env = { ...env };
  });

  it('reports the API version on the health check', () => {
    expect(controller.check()).toMatchObject({
      status: 'ok',
      apiVersion: API_VERSION,
    });
  });

  it('returns the compatibility policy without an app version', () => {
    expect(controller.compatibility()).toMatchObject({
      apiVersion: API_VERSION,
      appVersion: null,
      status: null,
    });
  });

  it('flags builds below the minimum as update_required', () => {
    process.env.MOBILE_MIN_SUPPORTED_APP_VERSION = '2.0.0';
    process.env.MOBILE_LATEST_APP_VERSION = '2.1.0';
    expect(controller.compatibility('1.9.9')).toMatchObject({
      appVersion: '1.9.9',
      status: 'update_required',
      minSupportedAppVersion: '2.0.0',
      latestAppVersion: '2.1.0',
    });
    expect(controller.compatibility('2.0.5').status).toBe('update_recommended');
    expect(controller.compatibility('2.1.0').status).toBe('supported');
  });

  it('rejects a malformed app version', () => {
    expect(() => controller.compatibility('not-a-version')).toThrow(
      BadRequestException,
    );
  });
});
