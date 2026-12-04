import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { successResponse } from '@common/utils';
import { normalizeEmail } from '@helper/commonHelper';
import { Organization } from '@modules/organization/entities/organization.entity';
import { PortalUser } from './entities/portal-user.entity';
import {
  PORTAL_ROLE_PERMISSIONS,
  PortalAuditAction,
  PortalPermission,
  PortalRole,
  PortalUserStatus,
  TENANT_ASSIGNABLE_PORTAL_ROLES,
  portalRoleHasPermission,
} from './developer-portal.constants';
import type { PortalSessionContext } from './developer-portal.types';
import { PortalTokenService } from './portal-token.service';
import { PortalAuditService } from './portal-audit.service';
import {
  PortalLoginDto,
  PortalRegisterDto,
  PortalUsersQueryDto,
} from './dto/developer-portal.dto';

const BCRYPT_ROUNDS = 10;
/** Compared against when the email is unknown, so timing does not leak accounts. */
let dummyPasswordHash: Promise<string> | null = null;
const getDummyPasswordHash = (): Promise<string> => {
  dummyPasswordHash ??= bcrypt.hash('portal-dummy-password', BCRYPT_ROUNDS);
  return dummyPasswordHash;
};

const INVALID_CREDENTIALS = 'Invalid email or password';
const REGISTRATION_ACCEPTED =
  'Registration received. An Altis administrator must approve the account before you can sign in.';

const PUBLIC_USER_FIELDS: (keyof PortalUser)[] = [
  'id',
  'email',
  'firstName',
  'lastName',
  'role',
  'status',
  'orgId',
  'statusChangedAt',
  'lastLoginAt',
  'createdAt',
];

export type PublicPortalUser = Pick<
  PortalUser,
  | 'id'
  | 'email'
  | 'firstName'
  | 'lastName'
  | 'role'
  | 'status'
  | 'orgId'
  | 'statusChangedAt'
  | 'lastLoginAt'
  | 'createdAt'
>;

export const toPublicPortalUser = (user: PortalUser): PublicPortalUser => ({
  id: user.id,
  email: user.email,
  firstName: user.firstName ?? null,
  lastName: user.lastName ?? null,
  role: user.role,
  status: user.status,
  orgId: user.orgId ?? null,
  statusChangedAt: user.statusChangedAt ?? null,
  lastLoginAt: user.lastLoginAt ?? null,
  createdAt: user.createdAt,
});

@Injectable()
export class DeveloperPortalService {
  constructor(
    @InjectRepository(PortalUser)
    private readonly portalUserRepository: Repository<PortalUser>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    private readonly portalTokenService: PortalTokenService,
    private readonly portalAuditService: PortalAuditService,
  ) {}

  // ---------------------------------------------------------------- auth

  /** Self-service sign-up. Accounts start PENDING_APPROVAL as DEVELOPER. */
  async register(dto: PortalRegisterDto) {
    const email = normalizeEmail(dto.email);
    const organization = await this.organizationRepository.findOne({
      where: { id: dto.orgId },
      select: ['id'],
    });
    if (!organization) {
      throw new BadRequestException('Organization not found');
    }

    const existing = await this.portalUserRepository.findOne({
      where: { email },
      select: ['id'],
    });
    if (!existing) {
      const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
      await this.portalUserRepository.save(
        this.portalUserRepository.create({
          email,
          passwordHash,
          firstName: dto.firstName ?? null,
          lastName: dto.lastName ?? null,
          role: PortalRole.DEVELOPER,
          status: PortalUserStatus.PENDING_APPROVAL,
          orgId: organization.id,
        }),
      );
    }

    // Same answer whether or not the email exists: no account enumeration.
    return successResponse(
      { status: PortalUserStatus.PENDING_APPROVAL },
      REGISTRATION_ACCEPTED,
    );
  }

  /**
   * Password sign-in. The org context is resolved from the account's single
   * organization link — clients cannot choose or switch it in P1.
   */
  async login(dto: PortalLoginDto) {
    const email = normalizeEmail(dto.email);
    const account = await this.portalUserRepository.findOne({
      where: { email },
      select: ['id', 'email', 'passwordHash', 'role', 'status', 'orgId'],
    });

    const passwordOk = await bcrypt.compare(
      dto.password,
      account?.passwordHash || (await getDummyPasswordHash()),
    );
    if (!account || !passwordOk) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (account.status === PortalUserStatus.PENDING_APPROVAL) {
      throw new UnauthorizedException(
        'Your account is awaiting approval by an Altis administrator',
      );
    }
    if (account.status !== PortalUserStatus.ENABLED) {
      throw new UnauthorizedException('Your account is disabled');
    }

    const orgId = await this.resolveSessionOrg(account);

    const { accessToken, expiresIn } = this.portalTokenService.sign({
      userId: account.id,
      email: account.email,
      role: account.role,
      orgId,
    });

    await this.portalUserRepository.update(account.id, {
      lastLoginAt: new Date(),
    });

    return successResponse(
      {
        accessToken,
        tokenType: 'Bearer',
        expiresIn,
        session: this.describeSession({
          userId: account.id,
          email: account.email,
          role: account.role,
          orgId,
        }),
      },
      'Signed in successfully',
    );
  }

  /**
   * Exactly one org per external session; the internal Altis role has none
   * (it acts across orgs through audited admin endpoints).
   */
  async resolveSessionOrg(
    account: Pick<PortalUser, 'role' | 'orgId'>,
  ): Promise<string | null> {
    if (account.role === PortalRole.ALTIS_SYSTEM_ADMIN) {
      return null;
    }
    if (!account.orgId) {
      throw new UnauthorizedException(
        'Your account is not linked to an organization',
      );
    }
    const organization = await this.organizationRepository.findOne({
      where: { id: account.orgId },
      select: ['id'],
    });
    if (!organization) {
      throw new UnauthorizedException(
        'Your organization is no longer available',
      );
    }
    return organization.id;
  }

  async getSession(session: PortalSessionContext) {
    let organization: { id: string; name: string } | null = null;
    if (session.orgId) {
      const org = await this.organizationRepository.findOne({
        where: { id: session.orgId },
        select: ['id', 'name'],
      });
      organization = org ? { id: org.id, name: org.name } : null;
    }
    return successResponse(
      { ...this.describeSession(session), organization },
      'Portal session fetched successfully',
    );
  }

  private describeSession(session: {
    userId: string;
    email: string;
    role: PortalRole;
    orgId: string | null;
  }) {
    return {
      userId: session.userId,
      email: session.email,
      role: session.role,
      orgId: session.orgId,
      product: 'dev-portal',
      isInternal: session.role === PortalRole.ALTIS_SYSTEM_ADMIN,
      permissions: [...PORTAL_ROLE_PERMISSIONS[session.role]],
    };
  }

  // ------------------------------------------------------- tenant team

  /** Lists the caller's own org team. Never crosses orgs. */
  async listTeam(session: PortalSessionContext) {
    const orgId = this.requireSessionOrg(session);
    const rows = await this.portalUserRepository.find({
      where: { orgId },
      select: PUBLIC_USER_FIELDS,
      order: { createdAt: 'ASC' },
    });
    return successResponse(
      rows.map(toPublicPortalUser),
      'Team fetched successfully',
    );
  }

  /**
   * Tenant developer admin changes a teammate's role inside their own org.
   * Cannot touch other orgs, cannot change their own role (no self-escalation)
   * and cannot hand out the internal Altis role.
   */
  async changeTeamMemberRole(
    session: PortalSessionContext,
    targetId: string,
    role: PortalRole,
  ) {
    const orgId = this.requireSessionOrg(session);
    if (targetId === session.userId) {
      throw new ForbiddenException('You cannot change your own role');
    }
    if (!TENANT_ASSIGNABLE_PORTAL_ROLES.includes(role)) {
      throw new ForbiddenException('You cannot assign this role');
    }

    const target = await this.portalUserRepository.findOne({
      where: { id: targetId, orgId },
      select: PUBLIC_USER_FIELDS,
    });
    if (!target) {
      // Same response for "other org" and "missing": no cross-org probing.
      throw new NotFoundException('Team member not found');
    }
    if (target.role === PortalRole.ALTIS_SYSTEM_ADMIN) {
      throw new ForbiddenException('You cannot change this account');
    }

    const previousRole = target.role;
    if (previousRole !== role) {
      await this.portalUserRepository.update(target.id, { role });
      target.role = role;
      await this.portalAuditService.record(session, {
        action: PortalAuditAction.TEAM_ROLE_CHANGED,
        targetOrgId: orgId,
        targetPortalUserId: target.id,
        details: { previousRole, role },
      });
    }

    return successResponse(
      toPublicPortalUser(target),
      'Team member role updated successfully',
    );
  }

  private requireSessionOrg(session: PortalSessionContext): string {
    if (!session.orgId) {
      throw new ForbiddenException(
        'This action requires an organization session',
      );
    }
    return session.orgId;
  }

  // -------------------------------------------------- Altis admin (cross-org)

  async adminListUsers(
    session: PortalSessionContext,
    query: PortalUsersQueryDto,
  ) {
    this.assertPermission(session, PortalPermission.USERS_APPROVE);
    const where: FindOptionsWhere<PortalUser> = {};
    if (query.orgId) where.orgId = query.orgId;
    if (query.status) where.status = query.status;

    const rows = await this.portalUserRepository.find({
      where,
      select: PUBLIC_USER_FIELDS,
      order: { createdAt: 'DESC' },
    });
    await this.portalAuditService.record(session, {
      action: PortalAuditAction.USERS_LISTED,
      targetOrgId: query.orgId ?? null,
      details: { status: query.status ?? null, count: rows.length },
    });
    return successResponse(
      rows.map(toPublicPortalUser),
      'Portal users fetched successfully',
    );
  }

  /** Approve (enable) or disable a portal account. Altis admin only; audited. */
  async adminSetUserStatus(
    session: PortalSessionContext,
    targetId: string,
    status: PortalUserStatus,
  ) {
    this.assertPermission(session, PortalPermission.USERS_APPROVE);
    if (
      status !== PortalUserStatus.ENABLED &&
      status !== PortalUserStatus.DISABLED
    ) {
      throw new BadRequestException('Status must be ENABLED or DISABLED');
    }
    if (targetId === session.userId && status === PortalUserStatus.DISABLED) {
      throw new BadRequestException('You cannot disable your own account');
    }

    const target = await this.findUserOrFail(targetId);
    if (
      status === PortalUserStatus.ENABLED &&
      target.role !== PortalRole.ALTIS_SYSTEM_ADMIN &&
      !target.orgId
    ) {
      throw new BadRequestException(
        'Link the account to an organization before enabling it',
      );
    }

    const previousStatus = target.status;
    if (previousStatus !== status) {
      const now = new Date();
      await this.portalUserRepository.update(target.id, {
        status,
        statusChangedBy: session.userId,
        statusChangedAt: now,
      });
      target.status = status;
      target.statusChangedAt = now;
    }
    await this.portalAuditService.record(session, {
      action: PortalAuditAction.USER_STATUS_CHANGED,
      targetOrgId: target.orgId,
      targetPortalUserId: target.id,
      details: { previousStatus, status },
    });

    return successResponse(
      toPublicPortalUser(target),
      'Portal user status updated successfully',
    );
  }

  /** Assign any portal role. Altis admin only; audited. */
  async adminSetUserRole(
    session: PortalSessionContext,
    targetId: string,
    role: PortalRole,
  ) {
    this.assertPermission(session, PortalPermission.ROLES_ASSIGN);
    if (targetId === session.userId) {
      throw new BadRequestException('You cannot change your own role');
    }
    const target = await this.findUserOrFail(targetId);
    if (role !== PortalRole.ALTIS_SYSTEM_ADMIN && !target.orgId) {
      throw new BadRequestException(
        'External roles require an organization link',
      );
    }

    const previousRole = target.role;
    if (previousRole !== role) {
      await this.portalUserRepository.update(target.id, { role });
      target.role = role;
    }
    await this.portalAuditService.record(session, {
      action: PortalAuditAction.USER_ROLE_CHANGED,
      targetOrgId: target.orgId,
      targetPortalUserId: target.id,
      details: { previousRole, role },
    });

    return successResponse(
      toPublicPortalUser(target),
      'Portal user role updated successfully',
    );
  }

  private async findUserOrFail(id: string): Promise<PortalUser> {
    const target = await this.portalUserRepository.findOne({
      where: { id },
      select: PUBLIC_USER_FIELDS,
    });
    if (!target) {
      throw new NotFoundException('Portal user not found');
    }
    return target;
  }

  /** Defence in depth: services re-check permissions, not only the guard. */
  private assertPermission(
    session: PortalSessionContext,
    permission: PortalPermission,
  ) {
    if (!portalRoleHasPermission(session.role, permission)) {
      throw new ForbiddenException(
        'You do not have permission to perform this action',
      );
    }
  }
}
