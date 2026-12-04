import {
  INVALID_VERIFICATION_CODE_MESSAGE,
  OTP_MAX_VERIFICATION_ATTEMPTS,
  OTP_TOO_MANY_ATTEMPTS_MESSAGE,
  Roles,
  UserStatus,
} from '@common/constants';
import { encrypt } from '@common/utils';
import { HttpException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService, FORGOT_PASSWORD_MESSAGE } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let userService: {
    findOne: jest.Mock;
    findUserById: jest.Mock;
    findUserByEmail: jest.Mock;
    findOrgIdsForUser: jest.Mock;
    patchForAuthFlow: jest.Mock;
    assertUserEligibleForJwt: jest.Mock;
  };
  let organizationService: {
    findByName: jest.Mock;
    findById: jest.Mock;
  };
  let jwtTokenService: {
    createJWTToken: jest.Mock;
    createJWTRefreshToken: jest.Mock;
    verifyJWTToken: jest.Mock;
  };
  let authSessionService: {
    revokeSession: jest.Mock;
    assertSessionActive: jest.Mock;
  };
  let authRefreshTokenService: {
    recordIssued: jest.Mock;
    consume: jest.Mock;
    revokeOtherSessions: jest.Mock;
  };

  const buildToken = (payload: Record<string, unknown>) =>
    encrypt(
      JSON.stringify({
        email: 'jane@example.com',
        tokenExpiryDate: new Date(Date.now() + 60_000).toISOString(),
        ...payload,
      }),
    );

  beforeEach(() => {
    userService = {
      findOne: jest.fn(),
      findUserById: jest.fn(),
      findUserByEmail: jest.fn(),
      findOrgIdsForUser: jest.fn(),
      patchForAuthFlow: jest.fn(),
      assertUserEligibleForJwt: jest.fn(),
    };
    organizationService = {
      findByName: jest.fn(),
      findById: jest.fn(),
    };
    jwtTokenService = {
      createJWTToken: jest.fn().mockReturnValue('access-token'),
      createJWTRefreshToken: jest.fn().mockReturnValue('refresh-token'),
      verifyJWTToken: jest.fn(),
    };
    authSessionService = {
      revokeSession: jest.fn().mockResolvedValue(undefined),
      assertSessionActive: jest.fn().mockResolvedValue(undefined),
    };
    authRefreshTokenService = {
      recordIssued: jest.fn().mockResolvedValue(undefined),
      consume: jest.fn().mockResolvedValue('rotated'),
      revokeOtherSessions: jest.fn().mockResolvedValue(0),
    };

    service = new AuthService(
      userService as never,
      organizationService as never,
      jwtTokenService as never,
      { get: jest.fn() } as never,
      {} as never,
      { success: jest.fn(), failure: jest.fn() } as never,
      { error: jest.fn() } as never,
      { getPermissions: jest.fn().mockResolvedValue([]) } as never,
      authSessionService as never,
      authRefreshTokenService as never,
    );
  });

  describe('logout / refresh revocation (RG-MOB-06)', () => {
    const sessionUser = {
      id: 'user-1',
      email: 'jane@example.com',
      role: Roles.DSP,
      org_id: 'org-1',
      login_key: 'login-1',
    };

    it('revokes the current session on logout and tells the client to clear its cache', async () => {
      const result = await service.logout(sessionUser);

      expect(authSessionService.revokeSession).toHaveBeenCalledWith(
        'user-1',
        'login-1',
      );
      expect(result.data).toEqual({ revoked: true, clearOfflineCache: true });
    });

    it('also revokes the session of a supplied refresh token owned by the user', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        id: 'user-1',
        login_key: 'login-2',
      });

      await service.logout(sessionUser, 'refresh-token');

      expect(authSessionService.revokeSession).toHaveBeenCalledWith(
        'user-1',
        'login-2',
      );
    });

    it('ignores a refresh token that belongs to another user', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        id: 'someone-else',
        login_key: 'login-x',
      });

      await service.logout(sessionUser, 'refresh-token');

      expect(authSessionService.revokeSession).toHaveBeenCalledTimes(1);
      expect(authSessionService.revokeSession).not.toHaveBeenCalledWith(
        'someone-else',
        'login-x',
      );
    });

    it('refuses to refresh a revoked (logged-out) session', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        ...sessionUser,
        token_type: 'refresh',
      });
      authSessionService.assertSessionActive.mockRejectedValue(
        new UnauthorizedException('Session has been signed out or revoked'),
      );

      await expect(service.refreshToken('refresh-token')).rejects.toThrow(
        'Session has been signed out or revoked',
      );
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
    });

    it('refreshes an active session', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        ...sessionUser,
        token_type: 'refresh',
      });
      userService.findOrgIdsForUser.mockResolvedValue(['org-1']);

      const result = await service.refreshToken('refresh-token');

      expect(authSessionService.assertSessionActive).toHaveBeenCalledWith(
        'login-1',
      );
      expect(result.data).toEqual(
        expect.objectContaining({ token: 'access-token' }),
      );
    });

    it('rejects an expired refresh token', async () => {
      jwtTokenService.verifyJWTToken.mockImplementation(() => {
        throw new Error('jwt expired');
      });

      await expect(service.refreshToken('refresh-token')).rejects.toThrow(
        'Refresh token expired or invalid',
      );
    });
  });

  describe('resolveAuthorizedLoginOrg', () => {
    const userId = 'user-1';
    const defaultOrgId = 'default-org-id';
    const otherOrgId = 'other-org-id';

    beforeEach(() => {
      organizationService.findByName.mockResolvedValue({
        id: defaultOrgId,
        name: 'Default Organization',
      });
    });

    it('rejects users with no org memberships', async () => {
      userService.findOrgIdsForUser.mockResolvedValue([]);

      await expect(service.resolveAuthorizedLoginOrg(userId)).rejects.toThrow(
        new UnauthorizedException('Organization not found'),
      );
    });

    it('allows requested org when user is a member', async () => {
      userService.findOrgIdsForUser.mockResolvedValue([
        defaultOrgId,
        otherOrgId,
      ]);
      organizationService.findById.mockResolvedValue({ id: otherOrgId });

      await expect(
        service.resolveAuthorizedLoginOrg(userId, otherOrgId),
      ).resolves.toBe(otherOrgId);
    });

    it('rejects requested org when user is not a member', async () => {
      userService.findOrgIdsForUser.mockResolvedValue([defaultOrgId]);
      organizationService.findById.mockResolvedValue({ id: otherOrgId });

      await expect(
        service.resolveAuthorizedLoginOrg(userId, otherOrgId),
      ).rejects.toThrow('Organization not found');
    });

    it('rejects invalid organization ids', async () => {
      userService.findOrgIdsForUser.mockResolvedValue([defaultOrgId]);
      organizationService.findById.mockResolvedValue(null);

      await expect(
        service.resolveAuthorizedLoginOrg(userId, 'missing-org'),
      ).rejects.toThrow('Organization not found');
    });

    it('prefers the default org only when the user is a verified member of it', async () => {
      userService.findOrgIdsForUser.mockResolvedValue([
        defaultOrgId,
        otherOrgId,
      ]);

      await expect(service.resolveAuthorizedLoginOrg(userId)).resolves.toBe(
        defaultOrgId,
      );
    });

    it('never grants the default org to a user who is not a member of it', async () => {
      userService.findOrgIdsForUser.mockResolvedValue([
        otherOrgId,
        'third-org-id',
      ]);

      await expect(service.resolveAuthorizedLoginOrg(userId)).rejects.toThrow(
        'Organization context is required',
      );
    });

    it('uses sole membership when org_id is omitted', async () => {
      userService.findOrgIdsForUser.mockResolvedValue([otherOrgId]);

      await expect(service.resolveAuthorizedLoginOrg(userId)).resolves.toBe(
        otherOrgId,
      );
    });
  });

  describe('validateOrganization', () => {
    it('returns null without an explicit org id (no default org fallback)', async () => {
      await expect(service.validateOrganization()).resolves.toBeNull();
      expect(organizationService.findByName).not.toHaveBeenCalled();
    });
  });

  describe('refreshToken org claim', () => {
    const withVerifiedToken = (payload: Record<string, unknown>) => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        token_type: 'refresh',
        login_key: 'login-1',
        ...payload,
      });
    };

    it('rejects refresh tokens without an org claim', async () => {
      withVerifiedToken({ id: 'user-1', email: 'jane@example.com' });

      await expect(service.refreshToken('refresh')).rejects.toThrow(
        'Refresh token missing organization claim',
      );
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
    });

    it('rejects refresh tokens whose org membership was revoked', async () => {
      withVerifiedToken({
        id: 'user-1',
        email: 'jane@example.com',
        org_id: 'org-b',
      });
      userService.findOrgIdsForUser.mockResolvedValue(['org-a']);

      await expect(service.refreshToken('refresh')).rejects.toThrow(
        'Organization not found',
      );
    });

    it('re-issues the access token for the same member org', async () => {
      withVerifiedToken({
        id: 'user-1',
        email: 'jane@example.com',
        org_id: 'org-a',
      });
      userService.findOrgIdsForUser.mockResolvedValue(['org-a']);

      await service.refreshToken('refresh');

      expect(jwtTokenService.createJWTToken).toHaveBeenCalledWith(
        expect.objectContaining({ org_id: 'org-a' }),
      );
    });
  });

  describe('login JWT org_id', () => {
    const loginUser = {
      id: 'user-1',
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: null,
      roleId: 'role-dsp',
      isActive: true,
      mustChangePassword: false,
      twoFactorEnabled: false,
      preferredLanguage: 'en' as const,
      role: { id: 'role-dsp', name: 'DSP', slug: Roles.DSP },
    };

    it('embeds verified org_id for DSP login', async () => {
      await service.login(loginUser, 'verified-org-id');

      expect(jwtTokenService.createJWTToken).toHaveBeenCalledWith(
        expect.objectContaining({ org_id: 'verified-org-id' }),
      );
    });

    it('embeds verified org_id for Admin login', async () => {
      const adminUser = {
        ...loginUser,
        roleId: 'role-admin',
        role: { id: 'role-admin', name: 'Admin', slug: Roles.ADMIN },
      };

      await service.login(adminUser, 'verified-org-id');

      expect(jwtTokenService.createJWTToken).toHaveBeenCalledWith(
        expect.objectContaining({
          org_id: 'verified-org-id',
          role: Roles.ADMIN,
        }),
      );
    });

    it('embeds verified org_id for Family login', async () => {
      const familyUser = {
        ...loginUser,
        roleId: 'role-family',
        role: { id: 'role-family', name: 'Family', slug: Roles.FAMILY },
      };

      await service.login(familyUser, 'verified-org-id');

      expect(jwtTokenService.createJWTToken).toHaveBeenCalledWith(
        expect.objectContaining({
          org_id: 'verified-org-id',
          role: Roles.FAMILY,
        }),
      );
    });

    it('embeds verified org_id for Super Admin login', async () => {
      const superAdminUser = {
        ...loginUser,
        roleId: 'role-super',
        role: {
          id: 'role-super',
          name: 'Super Admin',
          slug: Roles.SUPERADMIN,
        },
      };

      await service.login(superAdminUser, 'verified-org-id');

      expect(jwtTokenService.createJWTToken).toHaveBeenCalledWith(
        expect.objectContaining({
          org_id: 'verified-org-id',
          role: Roles.SUPERADMIN,
        }),
      );
    });
  });

  describe('refreshToken (mobile session renewal)', () => {
    const claims = {
      id: 'user-1',
      email: 'Jane@Example.com',
      role: Roles.DSP,
      role_id: 'role-dsp',
      org_id: 'org-1',
      is_seeded_superadmin: false,
      login_key: 'login-key',
    };

    beforeEach(() => {
      // refreshToken checks the org claim against the user's memberships.
      userService.findOrgIdsForUser.mockResolvedValue(['org-1']);
    });

    it('issues a new access token and rotates the refresh token', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        ...claims,
        token_type: 'refresh',
      });
      jwtTokenService.createJWTRefreshToken.mockReturnValue('rotated-refresh');

      const response = await service.refreshToken('old-refresh');

      expect(userService.assertUserEligibleForJwt).toHaveBeenCalledWith(
        'user-1',
      );
      expect(response.data).toEqual({
        token: 'access-token',
        refreshToken: 'rotated-refresh',
      });
      const expectedPayload = {
        ...claims,
        email: 'jane@example.com',
      };
      expect(jwtTokenService.createJWTToken).toHaveBeenCalledWith(
        expectedPayload,
      );
      expect(jwtTokenService.createJWTRefreshToken).toHaveBeenCalledWith(
        expectedPayload,
      );
    });

    it('rejects an access token presented as a refresh token', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        ...claims,
        token_type: 'access',
      });

      await expect(service.refreshToken('access')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
    });

    it('rejects an expired refresh token', async () => {
      jwtTokenService.verifyJWTToken.mockImplementation(() => {
        throw new Error('jwt expired');
      });

      await expect(service.refreshToken('expired')).rejects.toThrow(
        'Refresh token expired or invalid',
      );
    });

    // MED-SEC-01: there was no typ claim, so any unexpired token (including
    // a legacy access token with no token_type) was accepted as a refresh token.
    it('rejects a token with no token_type claim at /auth/refresh-token', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({ ...claims });

      await expect(service.refreshToken('untyped')).rejects.toThrow(
        'Refresh token expired or invalid',
      );
      expect(authRefreshTokenService.consume).not.toHaveBeenCalled();
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
    });

    it('rejects a refresh token that is not bound to a session', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        ...claims,
        login_key: undefined,
        token_type: 'refresh',
      });

      await expect(service.refreshToken('no-session')).rejects.toThrow(
        'Refresh token expired or invalid',
      );
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
    });

    it('consumes the presented refresh token and stores the rotated one', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        ...claims,
        token_type: 'refresh',
      });
      jwtTokenService.createJWTRefreshToken.mockReturnValue('rotated-refresh');

      await service.refreshToken('old-refresh');

      expect(authRefreshTokenService.consume).toHaveBeenCalledWith(
        'old-refresh',
        'user-1',
        'login-key',
      );
      expect(authRefreshTokenService.recordIssued).toHaveBeenCalledWith(
        'rotated-refresh',
        'user-1',
        'login-key',
      );
    });

    // MED-SEC-01: refresh tokens were never rotated, so a stolen one worked
    // for its whole 7-day life. Replaying a used token now fails.
    it('refuses a replayed (already rotated) refresh token', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        ...claims,
        token_type: 'refresh',
      });
      authRefreshTokenService.consume.mockRejectedValue(
        new UnauthorizedException(
          'Refresh token was already used; the session has been revoked',
        ),
      );

      await expect(service.refreshToken('replayed')).rejects.toThrow(
        'Refresh token was already used; the session has been revoked',
      );
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
      expect(authRefreshTokenService.recordIssued).not.toHaveBeenCalled();
    });
  });

  describe('refresh-token revocation on password change (MED-SEC-01)', () => {
    it('stores the refresh token issued at login', async () => {
      await service.login(
        {
          id: 'user-1',
          firstName: 'Jane',
          lastName: 'Doe',
          email: 'jane@example.com',
          phone: null,
          roleId: 'role-dsp',
          isActive: true,
          mustChangePassword: false,
          twoFactorEnabled: false,
          preferredLanguage: 'en',
          role: { id: 'role-dsp', name: 'DSP', slug: Roles.DSP },
        },
        'org-1',
      );

      const [refreshPayload] = jwtTokenService.createJWTRefreshToken.mock
        .calls[0] as [{ login_key: string }];
      expect(authRefreshTokenService.recordIssued).toHaveBeenCalledWith(
        'refresh-token',
        'user-1',
        refreshPayload.login_key,
      );
    });

    it('signs out the other sessions when the user changes their password', async () => {
      const hashed = await bcrypt.hash('OldPass@123', 4);
      userService.findUserById.mockResolvedValue({
        id: 'user-1',
        email: 'jane@example.com',
        password: hashed,
      });

      await service.changeOwnPassword(
        'user-1',
        'OldPass@123',
        'NewPass@456',
        'org-1',
        'current-login',
      );

      expect(authRefreshTokenService.revokeOtherSessions).toHaveBeenCalledWith(
        'user-1',
        'current-login',
      );
    });

    it('signs out every session after a password reset', async () => {
      const token = buildToken({ id: 'active-user-id' });
      userService.findUserById.mockResolvedValue({
        id: 'active-user-id',
        email: 'jane@example.com',
        password: null,
        status: UserStatus.ACTIVE,
        resetPassToken: token,
      });
      userService.findOrgIdsForUser.mockResolvedValue(['org-id']);

      await service.resetPassword({ token, new_password: 'Password@123' });

      expect(authRefreshTokenService.revokeOtherSessions).toHaveBeenCalledWith(
        'active-user-id',
      );
    });
  });

  describe('mobile session persistence (RG-MOB-01)', () => {
    const dspUser = {
      id: 'dsp-1',
      firstName: 'Dana',
      lastName: 'Smith',
      email: 'Dana@Example.com',
      phone: null,
      roleId: 'role-dsp',
      isActive: true,
      mustChangePassword: false,
      twoFactorEnabled: false,
      preferredLanguage: 'en' as const,
      role: { id: 'role-dsp', name: 'DSP', slug: Roles.DSP },
    };

    it('issues an access token and a refresh token from one session payload', async () => {
      const response = await service.login(dspUser, 'org-1');

      expect(response.data).toMatchObject({
        token: 'access-token',
        refreshToken: 'refresh-token',
        user: dspUser,
        permissions: {},
      });

      const [accessPayload] = jwtTokenService.createJWTToken.mock
        .calls[0] as [Record<string, unknown>];
      const [refreshPayload] = jwtTokenService.createJWTRefreshToken.mock
        .calls[0] as [Record<string, unknown>];
      expect(refreshPayload).toEqual(accessPayload);
      expect(accessPayload).toMatchObject({
        id: 'dsp-1',
        email: 'dana@example.com',
        role: Roles.DSP,
        role_id: 'role-dsp',
        org_id: 'org-1',
        login_key: expect.any(String),
      });
    });

    it('refresh keeps role, org and login key so the PWA resumes the same session', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        id: 'dsp-1',
        email: 'Dana@Example.com',
        role: Roles.DSP,
        role_id: 'role-dsp',
        org_id: 'org-1',
        is_seeded_superadmin: false,
        login_key: 'login-key-1',
        token_type: 'refresh',
      });
      userService.findOrgIdsForUser.mockResolvedValue(['org-1']);

      const response = await service.refreshToken('stored-refresh-token');

      expect(userService.assertUserEligibleForJwt).toHaveBeenCalledWith(
        'dsp-1',
      );
      expect(jwtTokenService.createJWTToken).toHaveBeenCalledWith({
        id: 'dsp-1',
        email: 'dana@example.com',
        role: Roles.DSP,
        role_id: 'role-dsp',
        org_id: 'org-1',
        is_seeded_superadmin: false,
        login_key: 'login-key-1',
      });
      // The refresh token is rotated so native shells keep a sliding session.
      expect(response.data).toEqual({
        token: 'access-token',
        refreshToken: 'refresh-token',
      });
    });

    it('rejects an expired or tampered refresh token with 401', async () => {
      jwtTokenService.verifyJWTToken.mockImplementation(() => {
        throw new Error('jwt expired');
      });

      await expect(service.refreshToken('expired')).rejects.toThrow(
        new UnauthorizedException('Refresh token expired or invalid'),
      );
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
    });

    it('ends the session on refresh once the account is deactivated', async () => {
      jwtTokenService.verifyJWTToken.mockReturnValue({
        id: 'dsp-1',
        email: 'dana@example.com',
        role: Roles.DSP,
        token_type: 'refresh',
        login_key: 'login-key-1',
      });
      userService.assertUserEligibleForJwt.mockRejectedValue(
        new UnauthorizedException('Account is inactive'),
      );

      await expect(
        service.refreshToken('stored-refresh-token'),
      ).rejects.toThrow('Account is inactive');
      expect(jwtTokenService.createJWTToken).not.toHaveBeenCalled();
    });
  });

  it('rejects invite validation when submitted token does not match stored token', async () => {
    const token = buildToken({ id: 'new-user-id' });
    userService.findUserById.mockResolvedValue({
      id: 'new-user-id',
      email: 'jane@example.com',
      status: UserStatus.INVITED,
      resetPassToken: 'different-stored-token',
    });

    await expect(service.validateInviteToken(token)).resolves.toEqual({
      isValid: false,
    });
  });

  it('accepts invite validation when URL-decoded token matches stored token', async () => {
    const storedToken = buildToken({ id: 'new-user-id' });
    const decodedToken = decodeURIComponent(storedToken);
    userService.findUserById.mockResolvedValue({
      id: 'new-user-id',
      email: 'jane@example.com',
      status: UserStatus.INVITED,
      resetPassToken: storedToken,
    });

    await expect(service.validateInviteToken(decodedToken)).resolves.toEqual({
      isValid: true,
      email: 'jane@example.com',
    });
  });

  it('rejects set password when submitted invite token is stale', async () => {
    const token = buildToken({ id: 'new-user-id' });
    userService.findUserById.mockResolvedValue({
      id: 'new-user-id',
      email: 'jane@example.com',
      status: UserStatus.INVITED,
      resetPassToken: 'different-stored-token',
    });

    await expect(
      service.setPassword({ token, new_password: 'Password@123' }),
    ).rejects.toThrow('Invalid token');
  });

  it('rejects reset password when submitted reset token is stale', async () => {
    const token = buildToken({ id: 'active-user-id' });
    userService.findUserById.mockResolvedValue({
      id: 'active-user-id',
      email: 'jane@example.com',
      password: null,
      status: UserStatus.ACTIVE,
      resetPassToken: 'different-stored-token',
    });

    await expect(
      service.resetPassword({ token, new_password: 'Password@123' }),
    ).rejects.toThrow('Invalid token');
  });

  it('activates invited user through invite setPassword flow', async () => {
    const token = buildToken({ id: 'new-user-id' });
    userService.findUserById.mockResolvedValue({
      id: 'new-user-id',
      email: 'jane@example.com',
      status: UserStatus.INVITED,
      resetPassToken: token,
    });
    userService.findOrgIdsForUser.mockResolvedValue(['org-id']);

    const response = await service.setPassword({
      token,
      new_password: 'Password@123',
    });

    expect(response.message).toBe('Password set successfully');
    expect(userService.patchForAuthFlow).toHaveBeenCalledWith(
      'new-user-id',
      expect.objectContaining({
        resetPassToken: null,
        password: 'Password@123',
        status: UserStatus.ACTIVE,
        mustChangePassword: false,
        activatedAt: expect.any(Date),
      }),
    );
  });

  it('rejects reset-token validation when submitted token is stale', async () => {
    const token = buildToken({ id: 'active-user-id' });
    userService.findUserById.mockResolvedValue({
      id: 'active-user-id',
      email: 'jane@example.com',
      resetPassToken: 'different-stored-token',
    });

    await expect(service.validateToken(token)).rejects.toThrow('Invalid token');
  });

  describe('forgotPassword enumeration resistance (LOW-SEC-04)', () => {
    let sendForgotPasswordMail: jest.Mock;

    beforeEach(() => {
      sendForgotPasswordMail = jest.fn().mockResolvedValue(undefined);
      service = new AuthService(
        userService as never,
        organizationService as never,
        jwtTokenService as never,
        { get: jest.fn() } as never,
        { sendForgotPasswordMail } as never,
        { success: jest.fn(), failure: jest.fn() } as never,
        { error: jest.fn() } as never,
        { getPermissions: jest.fn().mockResolvedValue([]) } as never,
        authSessionService as never,
        authRefreshTokenService as never,
      );
    });

    const realUser = (status: UserStatus) => ({
      id: 'user-id',
      email: 'jane@example.com',
      firstName: 'Jane',
      lastName: 'Doe',
      status,
      userOrgs: [{ orgId: 'org-id' }],
    });

    it('returns the same response for unknown, inactive and active accounts', async () => {
      userService.findUserByEmail.mockResolvedValueOnce(null);
      const unknown = await service.forgotPassword('missing@example.com');

      userService.findUserByEmail.mockResolvedValueOnce(
        realUser(UserStatus.INACTIVE),
      );
      const inactive = await service.forgotPassword('jane@example.com');

      userService.findUserByEmail.mockResolvedValueOnce(
        realUser(UserStatus.ACTIVE),
      );
      userService.findUserById.mockResolvedValueOnce({
        id: 'user-id',
        resetOtpFailedAttempts: 0,
        resetOtpLockUntil: null,
      });
      const active = await service.forgotPassword('jane@example.com');

      expect(unknown).toEqual(active);
      expect(inactive).toEqual(active);
      expect(active.message).toBe(FORGOT_PASSWORD_MESSAGE);
    });

    it('only sends the email for a real, eligible account', async () => {
      userService.findUserByEmail.mockResolvedValueOnce(null);
      await service.forgotPassword('missing@example.com');
      userService.findUserByEmail.mockResolvedValueOnce(
        realUser(UserStatus.INACTIVE),
      );
      await service.forgotPassword('jane@example.com');
      expect(sendForgotPasswordMail).not.toHaveBeenCalled();
      expect(userService.patchForAuthFlow).not.toHaveBeenCalled();

      userService.findUserByEmail.mockResolvedValueOnce(
        realUser(UserStatus.ACTIVE),
      );
      userService.findUserById.mockResolvedValueOnce({
        id: 'user-id',
        resetOtpFailedAttempts: 0,
        resetOtpLockUntil: null,
      });
      await service.forgotPassword('jane@example.com');
      expect(sendForgotPasswordMail).toHaveBeenCalledTimes(1);
    });
  });

  describe('OTP verification hardening', () => {
    const resetToken = buildToken({
      id: 'active-user-id',
      verificationCode: '123456',
    });

    it('returns a generic message when the user is unknown', async () => {
      userService.findUserByEmail.mockResolvedValue(null);

      await expect(
        service.validateVerificationCode('missing@example.com', '123456'),
      ).rejects.toThrow(
        new HttpException(
          INVALID_VERIFICATION_CODE_MESSAGE,
          expect.anything() as number,
        ),
      );
    });

    it('loads the reset OTP attempt counter and lock state for verification', async () => {
      userService.findUserByEmail.mockResolvedValue({
        id: 'active-user-id',
        email: 'jane@example.com',
        resetPassToken: resetToken,
        resetOtpFailedAttempts: 0,
        resetOtpLockUntil: null,
        userOrgs: [{ orgId: 'org-id' }],
      });

      await service.validateVerificationCode('jane@example.com', '123456');

      const options = userService.findUserByEmail.mock.calls[0][1] as {
        select: string[];
      };
      expect(options.select).toEqual(
        expect.arrayContaining([
          'resetPassToken',
          'resetOtpFailedAttempts',
          'resetOtpLockUntil',
        ]),
      );
    });

    it('accepts the correct reset OTP on the first try', async () => {
      userService.findUserByEmail.mockResolvedValue({
        id: 'active-user-id',
        email: 'jane@example.com',
        resetPassToken: resetToken,
        resetOtpFailedAttempts: 0,
        resetOtpLockUntil: null,
        userOrgs: [{ orgId: 'org-id' }],
      });

      const response = await service.validateVerificationCode(
        'jane@example.com',
        '123456',
      );

      expect(response.data).toEqual({ isValid: true, token: resetToken });
    });

    it('rejects the correct reset OTP once the failure threshold has locked the flow', async () => {
      userService.findUserByEmail.mockResolvedValue({
        id: 'active-user-id',
        email: 'jane@example.com',
        resetPassToken: null,
        resetOtpFailedAttempts: OTP_MAX_VERIFICATION_ATTEMPTS,
        resetOtpLockUntil: new Date(Date.now() + 60_000),
        userOrgs: [{ orgId: 'org-id' }],
      });

      await expect(
        service.validateVerificationCode('jane@example.com', '123456'),
      ).rejects.toThrow(
        new HttpException(
          OTP_TOO_MANY_ATTEMPTS_MESSAGE,
          expect.anything() as number,
        ),
      );
    });

    it('locks password-reset OTP verification after repeated failures', async () => {
      userService.findUserByEmail.mockResolvedValue({
        id: 'active-user-id',
        email: 'jane@example.com',
        resetPassToken: resetToken,
        resetOtpFailedAttempts: OTP_MAX_VERIFICATION_ATTEMPTS - 1,
        resetOtpLockUntil: null,
        userOrgs: [{ orgId: 'org-id' }],
      });

      await expect(
        service.validateVerificationCode('jane@example.com', '000000'),
      ).rejects.toThrow(
        new HttpException(
          OTP_TOO_MANY_ATTEMPTS_MESSAGE,
          expect.anything() as number,
        ),
      );

      expect(userService.patchForAuthFlow).toHaveBeenCalledWith(
        'active-user-id',
        expect.objectContaining({
          resetOtpFailedAttempts: OTP_MAX_VERIFICATION_ATTEMPTS,
          resetPassToken: null,
          resetOtpLockUntil: expect.any(Date),
        }),
      );
    });

    it('blocks forgot-password while reset OTP lockout is active', async () => {
      userService.findUserByEmail.mockResolvedValue({
        id: 'active-user-id',
        email: 'jane@example.com',
        firstName: 'Jane',
        lastName: 'Doe',
        status: UserStatus.ACTIVE,
        userOrgs: [{ orgId: 'org-id' }],
      });
      userService.findUserById.mockResolvedValue({
        id: 'active-user-id',
        resetOtpFailedAttempts: OTP_MAX_VERIFICATION_ATTEMPTS,
        resetOtpLockUntil: new Date(Date.now() + 60_000),
      });

      await expect(service.forgotPassword('jane@example.com')).rejects.toThrow(
        new HttpException(
          OTP_TOO_MANY_ATTEMPTS_MESSAGE,
          expect.anything() as number,
        ),
      );
    });

    it('locks login OTP verification after repeated failures', async () => {
      const challengeId = encrypt(
        JSON.stringify({
          id: 'active-user-id',
          email: 'jane@example.com',
          orgId: 'org-id',
          verificationCode: '654321',
          tokenExpiryDate: new Date(Date.now() + 60_000).toISOString(),
        }),
      );

      userService.findUserById.mockResolvedValue({
        id: 'active-user-id',
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: null,
        roleId: 'role-dsp',
        status: UserStatus.ACTIVE,
        mustChangePassword: false,
        allowOneToTwoCare: false,
        twoFactorEnabled: true,
        preferredLanguage: 'en',
        loginOtpToken: challengeId,
        loginOtpFailedAttempts: OTP_MAX_VERIFICATION_ATTEMPTS - 1,
        loginOtpLockUntil: null,
        role: { id: 'role-dsp', name: 'DSP', slug: Roles.DSP },
      });

      await expect(
        service.verifyLoginOtp(challengeId, '000000'),
      ).rejects.toThrow(
        new HttpException(
          OTP_TOO_MANY_ATTEMPTS_MESSAGE,
          expect.anything() as number,
        ),
      );

      expect(userService.patchForAuthFlow).toHaveBeenCalledWith(
        'active-user-id',
        expect.objectContaining({
          loginOtpFailedAttempts: OTP_MAX_VERIFICATION_ATTEMPTS,
          loginOtpToken: null,
          loginOtpLockUntil: expect.any(Date),
        }),
      );
    });
  });
});
