import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { LocalStrategy } from './strategies/local.strategy';
import { ACTIVITY_LOGS } from '@common/constants';

describe('LocalStrategy', () => {
  let strategy: LocalStrategy;
  let authService: {
    validateUser: jest.Mock;
    resolveAuthorizedLoginOrg: jest.Mock;
  };
  let activityLogger: { failure: jest.Mock };

  const activeUser = {
    id: 'user-1',
    email: 'dsp@example.com',
    isActive: true,
    mustChangePassword: false,
    role: { id: 'role-1', name: 'DSP', slug: 'DSP' },
  };

  beforeEach(() => {
    authService = {
      validateUser: jest.fn(),
      resolveAuthorizedLoginOrg: jest.fn(),
    };
    activityLogger = { failure: jest.fn() };
    strategy = new LocalStrategy(authService as never, activityLogger as never);
  });

  it('returns user with authorized org when membership validates', async () => {
    authService.validateUser.mockResolvedValue(activeUser);
    authService.resolveAuthorizedLoginOrg.mockResolvedValue('org-allowed');

    await expect(
      strategy.validate(
        { body: { org_id: 'org-allowed' } } as never,
        activeUser.email,
        'Password@123',
      ),
    ).resolves.toEqual({ ...activeUser, orgId: 'org-allowed' });

    expect(authService.resolveAuthorizedLoginOrg).toHaveBeenCalledWith(
      'user-1',
      'org-allowed',
    );
  });

  it('rejects login when resolveAuthorizedLoginOrg fails', async () => {
    authService.validateUser.mockResolvedValue(activeUser);
    authService.resolveAuthorizedLoginOrg.mockRejectedValue(
      new UnauthorizedException('Organization not found'),
    );

    await expect(
      strategy.validate(
        { body: { org_id: 'org-other' } } as never,
        activeUser.email,
        'Password@123',
      ),
    ).rejects.toThrow('Organization not found');

    expect(activityLogger.failure).toHaveBeenCalledWith(
      ACTIVITY_LOGS.LOGIN,
      expect.objectContaining({
        actorUserId: 'user-1',
        orgId: 'org-other',
      }),
    );
  });

  it('treats blank org_id as omitted', async () => {
    authService.validateUser.mockResolvedValue(activeUser);
    authService.resolveAuthorizedLoginOrg.mockResolvedValue('default-org');

    await strategy.validate(
      { body: { org_id: '   ' } } as never,
      activeUser.email,
      'Password@123',
    );

    expect(authService.resolveAuthorizedLoginOrg).toHaveBeenCalledWith(
      'user-1',
      undefined,
    );
  });

  it('preserves password-change required flow before org resolution', async () => {
    authService.validateUser.mockResolvedValue({
      ...activeUser,
      mustChangePassword: true,
    });

    await expect(
      strategy.validate(
        { body: {} } as never,
        activeUser.email,
        'Password@123',
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(authService.resolveAuthorizedLoginOrg).not.toHaveBeenCalled();
  });
});
