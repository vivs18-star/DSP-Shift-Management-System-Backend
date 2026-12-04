import {
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import {
  ACTIVITY_LOGS,
  DEFAULT_ORGANIZATION_NAME,
  INVALID_VERIFICATION_CODE_MESSAGE,
  OTP_LOCKOUT_MINUTES,
  OTP_MAX_VERIFICATION_ATTEMPTS,
  OTP_TOO_MANY_ATTEMPTS_MESSAGE,
  RESET_PASS_TOKEN_EXPIRY_MINUTES,
  getSeededSuperAdminEmail,
  UserStatus,
  normalizePreferredLanguage,
} from '@common/constants';
import {
  combineName,
  decrypt,
  encrypt,
  generateRandomNumber,
  successResponse,
} from '@common/utils';
import { UserService } from '@modules/user/user.service';
import { OrganizationService } from '@modules/organization/organization.service';
import { randomUUID } from 'crypto';
import { JwtTokenService } from './jwt-token.service';
import { LoginUserResponse } from './auth.type';
import { addMinutes } from 'date-fns';
import { ConfigService } from '@nestjs/config';
import { MailService } from '@shared/mail/mail.service';
import { ResetPasswordDto } from './dto/index.dto';
import { AppLogger } from '@common/logger/app.logger';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { RolesService } from '@modules/roles/roles.service';
import { normalizeEmail } from '@helper/commonHelper';
import type { AuthTokenPayload } from '@common/types';
import { AuthSessionService } from './auth-session.service';
import { AuthRefreshTokenService } from './auth-refresh-token.service';

const normalizeStoredToken = (token: string) => {
  let decoded = token;
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return encodeURIComponent(decoded);
};

type OtpFlow = 'reset' | 'login';

/** Same text for every account state, so forgot-password cannot enumerate accounts. */
export const FORGOT_PASSWORD_MESSAGE =
  'If an account exists for this email address, a password reset code has been sent.';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly organizationService: OrganizationService,
    private readonly jwtTokenService: JwtTokenService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly activityLogService: ActivityLogsService,
    private readonly logger: AppLogger,
    private readonly rolesService: RolesService,
    private readonly authSessionService: AuthSessionService,
    private readonly authRefreshTokenService: AuthRefreshTokenService,
  ) {}

  private isOtpLocked(lockUntil: Date | null | undefined): boolean {
    return !!(lockUntil && new Date(lockUntil) > new Date());
  }

  private assertOtpFlowNotLocked(lockUntil: Date | null | undefined): void {
    if (this.isOtpLocked(lockUntil)) {
      throw new HttpException(
        OTP_TOO_MANY_ATTEMPTS_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private otpAttemptFields(flow: OtpFlow): {
    attemptsKey: 'resetOtpFailedAttempts' | 'loginOtpFailedAttempts';
    lockUntilKey: 'resetOtpLockUntil' | 'loginOtpLockUntil';
    tokenKey: 'resetPassToken' | 'loginOtpToken';
  } {
    if (flow === 'reset') {
      return {
        attemptsKey: 'resetOtpFailedAttempts',
        lockUntilKey: 'resetOtpLockUntil',
        tokenKey: 'resetPassToken',
      };
    }
    return {
      attemptsKey: 'loginOtpFailedAttempts',
      lockUntilKey: 'loginOtpLockUntil',
      tokenKey: 'loginOtpToken',
    };
  }

  private async recordOtpVerificationFailure(
    userId: string,
    flow: OtpFlow,
    currentAttempts: number,
    orgId?: string,
    activityDescription?: string,
    activityLogKey: typeof ACTIVITY_LOGS.VERIFY_OTP = ACTIVITY_LOGS.VERIFY_OTP,
  ): Promise<never> {
    const { attemptsKey, lockUntilKey, tokenKey } = this.otpAttemptFields(flow);
    const nextAttempts = currentAttempts + 1;

    if (nextAttempts >= OTP_MAX_VERIFICATION_ATTEMPTS) {
      await this.userService.patchForAuthFlow(userId, {
        [attemptsKey]: nextAttempts,
        [lockUntilKey]: addMinutes(new Date(), OTP_LOCKOUT_MINUTES),
        [tokenKey]: null,
      });
    } else {
      await this.userService.patchForAuthFlow(userId, {
        [attemptsKey]: nextAttempts,
      });
    }

    if (activityDescription) {
      void this.activityLogService.failure(activityLogKey, {
        actorUserId: userId,
        orgId,
        resource: 'Auth',
        description: activityDescription,
      });
    }

    if (nextAttempts >= OTP_MAX_VERIFICATION_ATTEMPTS) {
      throw new HttpException(
        OTP_TOO_MANY_ATTEMPTS_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    throw new HttpException(
      INVALID_VERIFICATION_CODE_MESSAGE,
      HttpStatus.BAD_REQUEST,
    );
  }

  private async clearOtpAttemptState(userId: string, flow: OtpFlow) {
    const { attemptsKey, lockUntilKey } = this.otpAttemptFields(flow);
    await this.userService.patchForAuthFlow(userId, {
      [attemptsKey]: 0,
      [lockUntilKey]: null,
    });
  }

  private async resetExpiredOtpLockState(
    userId: string,
    flow: OtpFlow,
    lockUntil: Date | null | undefined,
  ) {
    if (lockUntil && !this.isOtpLocked(lockUntil)) {
      await this.clearOtpAttemptState(userId, flow);
    }
  }

  // async register(user: CreateUserDto) {
  //   const userByEmail = await this.userService.findUserByEmail(user.email);

  //   if (userByEmail) {
  //     throw new UnauthorizedException('User already exists');
  //   }
  //   // user.roleId = '5f0c0b4d-6c3d-4f0c-9a89-9f7e3ccaa4b1'; //temporary
  //   const newUser = await this.userService.create(user);

  //   if (!newUser) {
  //     throw new InternalServerErrorException('Something went wrong');
  //   }

  //   const token = this.jwtTokenService.createJWTToken({
  //     email: newUser.email,
  //     role: newUser.role.name,
  //     id: newUser.id,
  //     role_id: newUser.roleId,
  //   });

  //   const createdUser = {
  //     email: newUser.email,
  //     firstName: newUser.firstName,
  //     lastName: newUser.lastName,
  //     phone: newUser.phone,
  //     role: newUser.role.name,
  //   };

  //   return {
  //     message: 'User registered successfully',
  //     user: createdUser,
  //     token,
  //   };
  // }

  async validateUser(
    email: string,
    password: string,
  ): Promise<LoginUserResponse | null> {
    const normalizedEmail = normalizeEmail(email);
    const user = await this.userService.findUserByEmail(normalizedEmail, {
      select: [
        'id',
        'firstName',
        'lastName',
        'email',
        'phone',
        'roleId',
        'status',
        'password',
        'allowOneToTwoCare',
        'mustChangePassword',
        'twoFactorEnabled',
        'preferredLanguage',
      ],
      relations: ['role'],
    });
    if (!user) return null;

    if (!user.password) return null;

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return null;

    const isActive = user.status === UserStatus.ACTIVE;

    const responseUser = {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone ?? null,
      roleId: user.roleId ?? null,
      isActive,
      allowOneToTwoCare: user.allowOneToTwoCare ?? false,
      mustChangePassword: user.mustChangePassword ?? false,
      twoFactorEnabled: user.twoFactorEnabled ?? false,
      preferredLanguage: normalizePreferredLanguage(user.preferredLanguage),
      role: user.role
        ? {
            id: user.roleId,
            name: user.role.name,
            slug: user.role.slug,
          }
        : null,
    };

    return responseUser;
  }

  /**
   * Confirms that an explicitly requested organization exists. There is no
   * default-organization fallback: without an id this returns null.
   */
  async validateOrganization(orgId?: string): Promise<string | null> {
    const trimmed = orgId?.trim();
    if (!trimmed) return null;
    const organization = await this.organizationService.findById(trimmed);
    if (!organization) return null;
    return trimmed;
  }

  /**
   * Org used to attribute activity logs for unauthenticated account flows
   * (set/reset password): the user's own membership, never a default org.
   */
  private async resolveUserActivityOrgId(
    userId: string,
  ): Promise<string | null> {
    const memberOrgIds = await this.userService.findOrgIdsForUser(userId);
    return memberOrgIds[0] ?? null;
  }

  /**
   * Resolves the organization embedded in the JWT at login. The org must be
   * one of the user's memberships; a client-requested org is honoured only
   * when the user belongs to it. Without a requested org, the seeded
   * Default Organization is preferred ONLY if the user is a verified member
   * of it (membership-checked choice, never an access grant); otherwise the
   * org is resolved only when unambiguous (single membership).
   */
  async resolveAuthorizedLoginOrg(
    userId: string,
    requestedOrgId?: string,
  ): Promise<string> {
    const memberOrgIds = await this.userService.findOrgIdsForUser(userId);

    if (memberOrgIds.length === 0) {
      throw new UnauthorizedException('Organization not found');
    }

    if (requestedOrgId) {
      const resolvedOrgId = await this.validateOrganization(requestedOrgId);
      if (!resolvedOrgId || !memberOrgIds.includes(resolvedOrgId)) {
        throw new UnauthorizedException('Organization not found');
      }
      return resolvedOrgId;
    }

    const uniqueOrgIds = [...new Set(memberOrgIds)];
    if (uniqueOrgIds.length === 1) {
      return uniqueOrgIds[0];
    }

    const preferredOrg = await this.organizationService.findByName(
      DEFAULT_ORGANIZATION_NAME,
    );
    if (preferredOrg?.id && uniqueOrgIds.includes(preferredOrg.id)) {
      return preferredOrg.id;
    }

    throw new UnauthorizedException('Organization context is required');
  }

  async login(user: LoginUserResponse, orgId?: string) {
    try {
      if (user.twoFactorEnabled) {
        return this.startLoginOtpChallenge(user, orgId);
      }

      return this.issueLoginResponse(user, orgId);
    } catch (error) {
      this.logger.error(
        'Something went wrong in Login',
        error instanceof Error ? error : { detail: String(error) },
      );
      throw new InternalServerErrorException('Something went wrong in Login');
    }
  }

  private async issueLoginResponse(user: LoginUserResponse, orgId?: string) {
    const normalizedEmail = normalizeEmail(user?.email);
    const isSeededSuperAdmin =
      normalizedEmail === normalizeEmail(getSeededSuperAdminEmail());

    const loginKey = randomUUID();

    const authTokenPayload = {
      id: user?.id,
      email: normalizedEmail,
      role: user?.role?.slug,
      role_id: user?.roleId ?? user?.role?.id,
      org_id: orgId,
      is_seeded_superadmin: isSeededSuperAdmin,
      login_key: loginKey,
    };

    const token = this.jwtTokenService.createJWTToken(authTokenPayload);
    const refreshToken =
      this.jwtTokenService.createJWTRefreshToken(authTokenPayload);
    // MED-SEC-01: store the refresh token's hash so it is single-use.
    await this.authRefreshTokenService.recordIssued(
      refreshToken,
      user.id,
      loginKey,
    );

    void this.activityLogService.success(ACTIVITY_LOGS.LOGIN, {
      actorUserId: user.id,
      roleId: user?.roleId ?? user?.role?.id,
      orgId: orgId,
      resource: 'Auth',
      description: 'Login successfully',
    });

    let permissions = {};
    const roleId = user?.roleId ?? user?.role?.id;

    if (roleId) {
      const rolePerms = await this.rolesService.getPermissions(roleId);

      type PermissionType = {
        canView: boolean;
        canCreate: boolean;
        canEdit: boolean;
        canDelete: boolean;
      };

      const permissionsMap: Record<string, PermissionType> = {};

      permissions = rolePerms.reduce(
        (
          acc: Record<string, PermissionType>,
          p,
        ): Record<string, PermissionType> => {
          acc[p.module] = {
            canView: p.canView,
            canCreate: p.canCreate,
            canEdit: p.canEdit,
            canDelete: p.canDelete,
          };
          return acc;
        },
        permissionsMap,
      );
    }

    return successResponse(
      { token, refreshToken, user, permissions },
      'Login successfully!',
    );
  }

  private async startLoginOtpChallenge(
    user: LoginUserResponse,
    orgId?: string,
  ) {
    const otpUser = await this.userService.findUserById(user.id, {
      select: ['id', 'loginOtpFailedAttempts', 'loginOtpLockUntil'],
    });

    if (!otpUser) {
      throw new InternalServerErrorException('Something went wrong in Login');
    }

    this.assertOtpFlowNotLocked(otpUser.loginOtpLockUntil);
    await this.resetExpiredOtpLockState(
      otpUser.id,
      'login',
      otpUser.loginOtpLockUntil,
    );

    const normalizedEmail = normalizeEmail(user.email);
    const verificationCode = generateRandomNumber();
    const challengeId = encrypt(
      JSON.stringify({
        id: user.id,
        email: normalizedEmail,
        orgId,
        verificationCode,
        tokenExpiryDate: addMinutes(
          new Date(),
          RESET_PASS_TOKEN_EXPIRY_MINUTES,
        ),
      }),
    );

    await this.userService.patchForAuthFlow(user.id, {
      loginOtpToken: challengeId,
    });

    const name = combineName({ names: [user.firstName, user.lastName] });
    await this.mailService.sendLoginOtpMail(
      normalizedEmail,
      name,
      verificationCode.toString(),
    );

    void this.activityLogService.success(ACTIVITY_LOGS.LOGIN_OTP_SENT, {
      actorUserId: user.id,
      roleId: user?.roleId ?? user?.role?.id,
      orgId,
      resource: 'Auth',
      description: 'Login verification code sent',
    });

    return successResponse(
      { requiresOtp: true, challengeId },
      'Verification code sent to your email',
    );
  }

  async verifyLoginOtp(challengeId: string, verificationCode: string) {
    const challengeDetails = decrypt(challengeId);
    if (!challengeDetails) {
      throw new BadRequestException(INVALID_VERIFICATION_CODE_MESSAGE);
    }

    const {
      id,
      email,
      orgId,
      verificationCode: otp,
      tokenExpiryDate,
    } = JSON.parse(challengeDetails) as {
      id?: string;
      email?: string;
      orgId?: string;
      verificationCode: string | number;
      tokenExpiryDate: string;
    };

    if (!id || !email) {
      throw new BadRequestException(INVALID_VERIFICATION_CODE_MESSAGE);
    }

    const user = await this.userService.findUserById(id, {
      select: [
        'id',
        'firstName',
        'lastName',
        'email',
        'phone',
        'roleId',
        'status',
        'mustChangePassword',
        'allowOneToTwoCare',
        'twoFactorEnabled',
        'preferredLanguage',
        'loginOtpToken',
        'loginOtpFailedAttempts',
        'loginOtpLockUntil',
      ],
      relations: ['role'],
    });

    if (!user || !user.loginOtpToken) {
      throw new BadRequestException(INVALID_VERIFICATION_CODE_MESSAGE);
    }

    this.assertOtpFlowNotLocked(user.loginOtpLockUntil);
    await this.resetExpiredOtpLockState(
      user.id,
      'login',
      user.loginOtpLockUntil,
    );

    const isMatch =
      normalizeStoredToken(user.loginOtpToken) ===
        normalizeStoredToken(challengeId) &&
      new Date(tokenExpiryDate) > new Date() &&
      String(otp) === verificationCode;

    if (!isMatch || user.status !== UserStatus.ACTIVE) {
      await this.recordOtpVerificationFailure(
        user.id,
        'login',
        user.loginOtpFailedAttempts ?? 0,
        orgId,
        'Login verification failed',
        ACTIVITY_LOGS.LOGIN_OTP_VERIFIED,
      );
    }

    await this.userService.patchForAuthFlow(user.id, { loginOtpToken: null });
    await this.clearOtpAttemptState(user.id, 'login');

    const authorizedOrgId = await this.resolveAuthorizedLoginOrg(
      user.id,
      orgId,
    );

    void this.activityLogService.success(ACTIVITY_LOGS.LOGIN_OTP_VERIFIED, {
      actorUserId: user.id,
      roleId: user.roleId,
      orgId: authorizedOrgId,
      resource: 'Auth',
      description: 'Login verification completed',
    });

    return this.issueLoginResponse(
      {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone ?? null,
        roleId: user.roleId,
        isActive: user.status === UserStatus.ACTIVE,
        allowOneToTwoCare: user.allowOneToTwoCare ?? false,
        mustChangePassword: user.mustChangePassword,
        twoFactorEnabled: user.twoFactorEnabled,
        preferredLanguage: normalizePreferredLanguage(user.preferredLanguage),
        role: user.role
          ? {
              id: user.role.id,
              name: user.role.name,
              slug: user.role.slug,
            }
          : null,
      },
      authorizedOrgId,
    );
  }

  async refreshToken(refreshToken: string) {
    const decodedToken = (() => {
      try {
        return this.jwtTokenService.verifyJWTToken(refreshToken);
      } catch {
        throw new UnauthorizedException('Refresh token expired or invalid');
      }
    })();

    if (!decodedToken) {
      throw new UnauthorizedException('Refresh token expired or invalid');
    }

    if (!decodedToken.id) {
      throw new UnauthorizedException('Refresh token expired or invalid');
    }

    // MED-SEC-01: only tokens minted as refresh tokens may be exchanged. An
    // access token (or a legacy token with no `token_type`) is refused.
    if (decodedToken.token_type !== 'refresh') {
      throw new UnauthorizedException('Refresh token expired or invalid');
    }

    // Every refresh token is bound to a session; without one it cannot be
    // rotated or revoked.
    if (
      typeof decodedToken.login_key !== 'string' ||
      !decodedToken.login_key.trim()
    ) {
      throw new UnauthorizedException('Refresh token expired or invalid');
    }
    const loginKey = decodedToken.login_key;

    await this.userService.assertUserEligibleForJwt(decodedToken.id);
    // Logout / revocation: a signed-out session cannot mint new access tokens.
    await this.authSessionService.assertSessionActive(loginKey);

    if (typeof decodedToken.email !== 'string' || !decodedToken.email.trim()) {
      throw new UnauthorizedException('Refresh token missing email claim');
    }

    // Fail closed: never mint an access token without trusted org context
    // (legacy refresh tokens without `org_id` must log in again).
    if (
      typeof decodedToken.org_id !== 'string' ||
      !decodedToken.org_id.trim()
    ) {
      throw new UnauthorizedException(
        'Refresh token missing organization claim',
      );
    }

    // The org claim must still be one of the user's memberships (membership
    // may have been revoked since the refresh token was issued).
    const memberOrgIds = await this.userService.findOrgIdsForUser(
      decodedToken.id,
    );
    if (!memberOrgIds.includes(decodedToken.org_id)) {
      throw new UnauthorizedException('Organization not found');
    }

    // MED-SEC-01: a refresh token is single-use. Replaying one that was
    // already rotated revokes the session (and throws).
    await this.authRefreshTokenService.consume(
      refreshToken,
      decodedToken.id,
      loginKey,
    );

    const tokenPayload = {
      id: decodedToken.id,
      email: normalizeEmail(decodedToken.email),
      role: decodedToken.role,
      role_id: decodedToken.role_id,
      org_id: decodedToken.org_id,
      is_seeded_superadmin: decodedToken.is_seeded_superadmin,
      login_key: loginKey,
    };

    const token = this.jwtTokenService.createJWTToken(tokenPayload);
    // Rotate the refresh token so native shells (iOS/Android) that resume or
    // cold-start within the refresh window keep a sliding session.
    const rotatedRefreshToken =
      this.jwtTokenService.createJWTRefreshToken(tokenPayload);
    await this.authRefreshTokenService.recordIssued(
      rotatedRefreshToken,
      decodedToken.id,
      loginKey,
    );
    return successResponse(
      { token, refreshToken: rotatedRefreshToken },
      'Access token generated successfully',
    );
  }

  async forgotPassword(email: string) {
    const normalizedEmail = normalizeEmail(email);
    const user = await this.userService.findUserByEmail(normalizedEmail, {
      select: ['id', 'email', 'firstName', 'lastName', 'status'],
      relations: ['userOrgs'],
    });

    // Unknown, inactive and otherwise ineligible accounts get exactly the same
    // response as a real one, so this endpoint cannot be used to enumerate
    // accounts. Only eligible accounts are actually sent an email.
    const genericResponse = successResponse(null, FORGOT_PASSWORD_MESSAGE);

    if (!user) {
      return genericResponse;
    }

    const allowInvitedForgot =
      this.configService.get<string>(
        'ALLOW_FORGOT_PASSWORD_FOR_INVITED',
        'true',
      ) !== 'false';

    const eligible =
      user.status === UserStatus.ACTIVE ||
      (user.status === UserStatus.INVITED && allowInvitedForgot);

    if (!eligible) {
      return genericResponse;
    }

    const otpStateUser = await this.userService.findUserById(user.id, {
      select: ['id', 'resetOtpFailedAttempts', 'resetOtpLockUntil'],
    });

    if (!otpStateUser) {
      return genericResponse;
    }

    this.assertOtpFlowNotLocked(otpStateUser.resetOtpLockUntil);
    await this.resetExpiredOtpLockState(
      otpStateUser.id,
      'reset',
      otpStateUser.resetOtpLockUntil,
    );

    const { id, firstName, lastName } = user;
    const orgId = user.userOrgs?.[0]?.orgId;

    const verificationCode = generateRandomNumber();

    const token = encrypt(
      JSON.stringify({
        id,
        email: normalizedEmail,
        verificationCode,
        tokenExpiryDate: addMinutes(
          new Date(),
          RESET_PASS_TOKEN_EXPIRY_MINUTES,
        ),
      }),
    );

    await this.userService.patchForAuthFlow(id, { resetPassToken: token });

    const name = combineName({ names: [firstName, lastName] });
    try {
      await this.mailService.sendForgotPasswordMail(
        normalizedEmail,
        name,
        verificationCode.toString(),
      );
    } catch (error) {
      const errText = error instanceof Error ? error.message : String(error);
      await this.activityLogService.failure(ACTIVITY_LOGS.FORGOT_PASSWORD, {
        actorUserId: id,
        orgId,
        resource: 'Auth',
        description: `Failed to send forgot password email to ${email}: ${errText}`,
      });
      // Do not surface the failure: a 5xx here would reveal that the account
      // exists. The failure is recorded in the activity log above.
      return genericResponse;
    }

    return genericResponse;
  }

  async validateToken(token: string) {
    const tokenDetails = decrypt(token);
    const tokenObj = tokenDetails
      ? (JSON.parse(tokenDetails) as {
          id: string;
          email: string;
          tokenExpiryDate: string;
        })
      : null;

    if (!tokenObj) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    const user = await this.userService.findUserById(tokenObj.id, {
      select: ['id', 'resetPassToken'],
    });

    if (!user?.resetPassToken) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }
    if (
      normalizeStoredToken(user.resetPassToken) !== normalizeStoredToken(token)
    ) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    const tokenExpiryDate = new Date(tokenObj?.tokenExpiryDate);
    const now = new Date();
    const isValidateToken = now < tokenExpiryDate;

    if (!isValidateToken) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    return successResponse({ isValid: isValidateToken });
  }

  async validateVerificationCode(email: string, verificationCode: string) {
    const normalizedEmail = normalizeEmail(email);
    const user = await this.userService.findUserByEmail(normalizedEmail, {
      select: [
        'id',
        'email',
        'resetPassToken',
        'resetOtpFailedAttempts',
        'resetOtpLockUntil',
      ],
      relations: ['userOrgs'],
    });

    if (!user) {
      throw new HttpException(
        INVALID_VERIFICATION_CODE_MESSAGE,
        HttpStatus.BAD_REQUEST,
      );
    }

    const orgId = user.userOrgs?.[0]?.orgId;
    const resetPasswordToken = user.resetPassToken;

    this.assertOtpFlowNotLocked(user.resetOtpLockUntil);
    await this.resetExpiredOtpLockState(
      user.id,
      'reset',
      user.resetOtpLockUntil,
    );

    if (!resetPasswordToken) {
      throw new HttpException(
        INVALID_VERIFICATION_CODE_MESSAGE,
        HttpStatus.BAD_REQUEST,
      );
    }

    const resetPasswordTokenDetails = decrypt(resetPasswordToken);
    if (!resetPasswordTokenDetails) {
      throw new HttpException(
        INVALID_VERIFICATION_CODE_MESSAGE,
        HttpStatus.BAD_REQUEST,
      );
    }

    const { verificationCode: otp, tokenExpiryDate } = JSON.parse(
      resetPasswordTokenDetails,
    ) as { verificationCode: string | number; tokenExpiryDate: string };

    const isMatch =
      new Date(tokenExpiryDate) > new Date() &&
      String(otp) === verificationCode;

    if (!isMatch) {
      await this.recordOtpVerificationFailure(
        user.id,
        'reset',
        user.resetOtpFailedAttempts ?? 0,
        orgId,
        `Invalid verification code for ${email}`,
      );
    }

    await this.clearOtpAttemptState(user.id, 'reset');

    await this.activityLogService.success(ACTIVITY_LOGS.VERIFY_OTP, {
      actorUserId: user.id,
      orgId,
      resource: 'Auth',
      description: `Verification code validated for ${email}`,
    });

    return successResponse({ isValid: isMatch, token: resetPasswordToken });
  }

  async validateInviteToken(token: string) {
    if (!token) {
      return { isValid: false };
    }

    try {
      const tokenInfo = decrypt(token);

      if (!tokenInfo) {
        return { isValid: false };
      }

      const { id, tokenExpiryDate } = JSON.parse(tokenInfo) as {
        id?: string;
        email: string;
        tokenExpiryDate: string;
      };

      if (!id) {
        return { isValid: false };
      }

      const user = await this.userService.findUserById(id, {
        select: ['id', 'email', 'status', 'resetPassToken'],
      });

      if (!user) {
        return { isValid: false };
      }

      if (!user.resetPassToken) {
        return { isValid: false };
      }

      if (
        normalizeStoredToken(user.resetPassToken) !==
        normalizeStoredToken(token)
      ) {
        return { isValid: false };
      }

      if (user.status !== UserStatus.INVITED) {
        return { isValid: false };
      }

      const isTokenValid = new Date(tokenExpiryDate) > new Date();

      return { isValid: isTokenValid, email: user.email };
    } catch {
      return { isValid: false };
    }
  }

  async setPassword(data: ResetPasswordDto) {
    const { token, new_password } = data;

    if (!token) {
      throw new HttpException('Token not Found', HttpStatus.BAD_REQUEST);
    }

    const tokenInfo = decrypt(token);
    if (!tokenInfo) {
      throw new HttpException('Token not Found', HttpStatus.BAD_REQUEST);
    }

    const { id, email } = JSON.parse(tokenInfo) as {
      id?: string;
      email: string;
    };

    if (!id) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    const user = await this.userService.findUserById(id, {
      select: ['id', 'email', 'status', 'resetPassToken'],
    });

    if (!user) {
      throw new HttpException('User not found', HttpStatus.BAD_REQUEST);
    }

    const storedToken = user.resetPassToken;
    if (!storedToken) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }
    if (normalizeStoredToken(storedToken) !== normalizeStoredToken(token)) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    const storedTokenDetails = decrypt(storedToken);
    if (!storedTokenDetails) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    const { tokenExpiryDate } = JSON.parse(storedTokenDetails) as {
      tokenExpiryDate: string;
    };
    const isTokenValid = new Date(tokenExpiryDate) > new Date();

    if (!isTokenValid) {
      throw new HttpException('Token expired', HttpStatus.BAD_REQUEST);
    }

    // Check if user was invited
    if (user.status !== UserStatus.INVITED) {
      throw new HttpException('Invalid user status', HttpStatus.BAD_REQUEST);
    }

    const orgId = await this.resolveUserActivityOrgId(user.id);
    if (!orgId) {
      throw new HttpException('Organization not found', HttpStatus.BAD_REQUEST);
    }

    // Set password and activate user
    await this.userService.patchForAuthFlow(user.id, {
      resetPassToken: null,
      password: new_password,
      status: UserStatus.ACTIVE,
      mustChangePassword: false,
      activatedAt: new Date(),
    });

    await this.activityLogService.success(ACTIVITY_LOGS.RESET_PASSWORD, {
      actorUserId: user.id,
      orgId: orgId,
      resource: 'Auth',
      description: `Password set successfully for ${email}`,
    });

    return successResponse(null, 'Password set successfully');
  }

  async resetPassword(data: ResetPasswordDto) {
    const { token, new_password } = data;

    if (!token) {
      throw new HttpException('Token not Found', HttpStatus.BAD_REQUEST);
    }

    const tokenInfo = decrypt(token);

    if (!tokenInfo) {
      throw new HttpException('Token not Found', HttpStatus.BAD_REQUEST);
    }

    const { id, email } = JSON.parse(tokenInfo) as {
      id?: string;
      email: string;
    };

    const resetPasswordUserSelect = [
      'id',
      'email',
      'status',
      'resetPassToken',
      'password',
    ] as const;
    const user = id
      ? await this.userService.findUserById(id, {
          select: [...resetPasswordUserSelect],
        })
      : await this.userService.findUserByEmail(normalizeEmail(email), {
          select: [...resetPasswordUserSelect],
        });

    if (!user) {
      throw new HttpException('User not found', HttpStatus.BAD_REQUEST);
    }

    const storedToken = user.resetPassToken;

    if (!storedToken) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }
    if (normalizeStoredToken(storedToken) !== normalizeStoredToken(token)) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    const storedTokenDetails = decrypt(storedToken);

    if (!storedTokenDetails) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    const { tokenExpiryDate } = JSON.parse(storedTokenDetails) as {
      tokenExpiryDate: string;
    };

    const isTokenValid = new Date(tokenExpiryDate) > new Date();

    if (!isTokenValid) {
      throw new HttpException('Invalid token', HttpStatus.BAD_REQUEST);
    }

    if (user.password) {
      const isSamePassword = await bcrypt.compare(new_password, user.password);
      if (isSamePassword) {
        throw new HttpException(
          'Your current and previous password could not be same',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const orgId = await this.resolveUserActivityOrgId(user.id);
    if (!orgId)
      throw new HttpException('Organization not found', HttpStatus.BAD_REQUEST);

    const activationUpdate =
      user.status === UserStatus.INVITED
        ? { status: UserStatus.ACTIVE, activatedAt: new Date() }
        : {};

    await this.userService.patchForAuthFlow(user.id, {
      resetPassToken: null,
      password: new_password,
      mustChangePassword: false,
      ...activationUpdate,
    });

    // MED-SEC-01: a password reset signs out every existing session.
    await this.authRefreshTokenService.revokeOtherSessions(user.id);

    await this.activityLogService.success(ACTIVITY_LOGS.RESET_PASSWORD, {
      actorUserId: user.id,
      orgId: orgId,
      resource: 'Auth',
      description: `Password reset successfully for ${email}`,
    });

    return successResponse(null, 'Password reset successfully');
  }

  async changePassword(
    userId: string,
    new_password: string,
    orgId?: string,
    loginKey?: string,
  ) {
    const user = await this.userService.findUserById(userId, {
      select: ['id', 'email', 'password', 'mustChangePassword', 'status'],
    });

    if (!user) {
      throw new HttpException('User not found', HttpStatus.BAD_REQUEST);
    }

    if (!user.mustChangePassword) {
      throw new HttpException(
        'Password change is not required for this account',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (user.password) {
      const isSamePassword = await bcrypt.compare(new_password, user.password);
      if (isSamePassword) {
        throw new HttpException(
          'Your current and previous password could not be same',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    await this.userService.patchForAuthFlow(user.id, {
      password: new_password,
      mustChangePassword: false,
    });

    // MED-SEC-01: sign out the user's other sessions after a password change.
    await this.authRefreshTokenService.revokeOtherSessions(user.id, loginKey);

    await this.activityLogService.success(ACTIVITY_LOGS.RESET_PASSWORD, {
      actorUserId: user.id,
      orgId: orgId,
      resource: 'Auth',
      description: `Required password change completed for ${user.email}`,
    });

    return successResponse(null, 'Password changed successfully');
  }

  async changeOwnPassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    orgId?: string,
    loginKey?: string,
  ) {
    const user = await this.userService.findUserById(userId, {
      select: ['id', 'email', 'password'],
    });

    if (!user?.password) {
      throw new UnauthorizedException('Unable to change password');
    }

    const isCurrentPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );
    if (!isCurrentPasswordValid) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      throw new HttpException(
        'Your current and previous password could not be same',
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.userService.patchForAuthFlow(user.id, {
      password: newPassword,
      mustChangePassword: false,
    });

    // MED-SEC-01: changing the password signs out the user's other sessions;
    // the session that made the change keeps working.
    await this.authRefreshTokenService.revokeOtherSessions(user.id, loginKey);

    await this.activityLogService.success(ACTIVITY_LOGS.RESET_PASSWORD, {
      actorUserId: user.id,
      orgId,
      resource: 'Auth',
      description: 'Password changed successfully',
    });

    return successResponse(null, 'Password changed successfully');
  }

  /**
   * Ends the current session: its login_key is revoked so the refresh token
   * cannot mint new access tokens and offline cache snapshots are refused.
   * The client must also wipe its encrypted cache and drop the cache key.
   */
  async logout(user: AuthTokenPayload, refreshToken?: string) {
    if (!user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    const loginKeys = new Set<string>();
    if (user.login_key) loginKeys.add(user.login_key);

    if (refreshToken) {
      try {
        const decoded = this.jwtTokenService.verifyJWTToken(refreshToken);
        if (decoded?.id === user.id && decoded.login_key) {
          loginKeys.add(decoded.login_key);
        }
      } catch {
        // Expired/invalid refresh token: nothing more to revoke.
      }
    }

    for (const loginKey of loginKeys) {
      await this.authSessionService.revokeSession(user.id, loginKey);
    }

    void this.activityLogService.success(ACTIVITY_LOGS.LOGOUT, {
      actorUserId: user.id,
      roleId: user.role_id,
      orgId: user.org_id,
      resource: 'Auth',
      description: 'Logout successfully',
    });

    return successResponse(
      { revoked: loginKeys.size > 0, clearOfflineCache: true },
      'Logged out successfully',
    );
  }

  async getMyPermissions(user: {
    id?: string;
    role?: string;
    role_id?: string;
  }) {
    // Verify the user is still active / not deleted.
    // Throws UnauthorizedException (401) if soft-deleted or inactive;
    // BaseApiClient refresh path will also fail and call sessionInvalidatedRedirectToLogin().
    if (user.id) {
      await this.userService.assertUserEligibleForJwt(user.id);
    }

    const roleId = user.role_id;

    if (!roleId) {
      return successResponse({}, 'No role assigned');
    }

    const rolePerms = await this.rolesService.getPermissions(roleId);

    type PermissionType = {
      canView: boolean;
      canCreate: boolean;
      canEdit: boolean;
      canDelete: boolean;
    };

    const permissionsMap: Record<string, PermissionType> = {};
    const permissions = rolePerms.reduce(
      (
        acc: Record<string, PermissionType>,
        p,
      ): Record<string, PermissionType> => {
        acc[p.module] = {
          canView: p.canView,
          canCreate: p.canCreate,
          canEdit: p.canEdit,
          canDelete: p.canDelete,
        };
        return acc;
      },
      permissionsMap,
    );

    return successResponse(permissions, 'Permissions fetched successfully');
  }
}
