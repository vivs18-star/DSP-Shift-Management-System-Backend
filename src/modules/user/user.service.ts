import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { User } from './entities/user.entity';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Brackets,
  FindOneOptions,
  In,
  IsNull,
  Raw,
  Repository,
  SelectQueryBuilder,
  WhereExpressionBuilder,
} from 'typeorm';
import { USER_LIST_SORT_COLUMNS } from '@common/constants/list-sort.constants';
import {
  resolveListSortColumn,
  resolveListSortOrder,
} from '@common/dto/list-sort-query.helpers';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { QueryBuilderService } from '@common/utils/queryBuilder/queryBuilder.service';

import * as bcrypt from 'bcrypt';
import * as moment from 'moment-timezone';
import {
  ACTIVITY_LOGS,
  Roles,
  SHIFT_STATUS,
  UserStatus,
  getSeededSuperAdminEmail,
  CHAT_PARTICIPANT_ROLE_SLUGS,
  normalizePreferredLanguage,
} from '@common/constants';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { assignUnityAdminToDsp } from '@modules/patient/unity-admin-client';
import {
  softRemoveCaregiverLinksForPairs,
  softRemoveCaregiverLinksForUser,
} from '@modules/caregiver-patient/caregiver-patient.soft-remove';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import {
  softRemoveResponsiblePartyLinksForPairs,
  softRemoveResponsiblePartyLinksForUser,
} from '@modules/responsible-party-patient/responsible-party-patient.soft-remove';
import { IUser } from './dto/update-user.dto';
import { applyUserDspListFilters } from './user-dsp-list-filters';
import {
  assertDspDemographicsRequired,
  shouldValidateUserProfileCompleteness,
} from './user-dsp-profile.util';
import {
  dspProfileFieldsToClearOnRoleChange,
  resolveDspProfileFieldsForWrite,
} from './user-dsp-profile.util';
import { resolveUserLocationFields } from './user-state-county.util';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { MailService } from '@shared/mail/mail.service';
import { successResponse } from '@common/utils';
import { NotificationService } from '@modules/notification/notification.service';
import { NotificatinEvent } from '@modules/notification/types';
import {
  generateRandomNumber,
  encrypt,
  decrypt,
  combineName,
} from '@common/utils';
import { INVITE_TOKEN_EXPIRY_HOURS } from '@common/constants';
import { addHours } from 'date-fns';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { TriggerType } from '@modules/workflow/types';
import { normalizeEmail, normalizePhone } from '@helper/commonHelper';
import {
  resolveEmailBaseUrl,
  resolvePrivacyPolicyUrl,
} from '@config/app.config';
import {
  REINVITE_COOLDOWN_CODE,
  reinviteCooldownRemainingMs,
} from './reinvite-cooldown';
import { UserCertificationLicense } from './entities/user-certification-license.entity';
import { UserContinuingEducation } from './entities/user-continuing-education.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FilesService } from '@modules/files/files.service';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { CreateUserCertificationLicenseDto } from './dto/create-user-certification-license.dto';
import { UpdateUserCertificationLicenseDto } from './dto/update-user-certification-license.dto';
import { CreateUserContinuingEducationDto } from './dto/create-user-continuing-education.dto';
import { UpdateUserContinuingEducationDto } from './dto/update-user-continuing-education.dto';
import { UpdateSelfProfileDto } from './dto/self-profile.dto';
import { CareAvailabilityService } from '@modules/care-availability/care-availability.service';
import { writeCareAfterUserCreate } from '@modules/care-availability/care-availability.rules';
import type { UpsertCareAvailabilityDto } from '@modules/care-availability/dto/upsert-care-availability.dto';
import {
  PREFERRED_COMMUNICATION_METHODS,
  UI_SCALE_VALUES,
  UpdateCommunicationPreferencesDto,
  UpdateDisplayPreferencesDto,
  UpdateSecuritySettingsDto,
  UpdateLanguagePreferenceDto,
  CompleteWelcomePreferencesDto,
} from './dto/user-preferences.dto';
import {
  applyUserVisibilityScopeForActor,
  resolveUserReadColumns,
  stripSensitiveUserFields,
} from './user-read-api.util';

export const USER_PHONE_DUPLICATE_MESSAGE =
  'This phone number is already assigned to another user';

export const USER_EMAIL_DUPLICATE_MESSAGE =
  'This email is already assigned to another user';

/** @deprecated Use USER_PHONE_DUPLICATE_MESSAGE */
export const DSP_PHONE_DUPLICATE_MESSAGE = USER_PHONE_DUPLICATE_MESSAGE;

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(OrgUser)
    private readonly userOrgRepository: Repository<OrgUser>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepository: Repository<CaregiverPatient>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(ResponsiblePartyPatient)
    private readonly responsiblePartyPatientRepository: Repository<ResponsiblePartyPatient>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(UserCertificationLicense)
    private readonly userCertificationLicenseRepository: Repository<UserCertificationLicense>,
    @InjectRepository(UserContinuingEducation)
    private readonly userContinuingEducationRepository: Repository<UserContinuingEducation>,
    @InjectRepository(FileRecord)
    private readonly fileRecordRepository: Repository<FileRecord>,
    private readonly activityLogger: ActivityLogsService,
    private readonly mailService: MailService,
    private readonly notificationService: NotificationService,
    private readonly queryBuilderService: QueryBuilderService,
    private readonly eventEmitter: EventEmitter2,
    private readonly filesService: FilesService,
    private readonly careAvailabilityService: CareAvailabilityService,
  ) {}

  private assertClientIdsForRole(roleSlug: string, clientIds: string[]): void {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
    if (roleSlug !== Roles.FAMILY) return;

    if (clientIds.length === 0) {
      throw new BadRequestException(
        'Family role users must be assigned exactly one client',
      );
    }

    if (clientIds.length > 1) {
      throw new BadRequestException(
        'Family role users can be assigned at most one client',
      );
    }
  }

  /**
   * Address is required for every role except SuperAdmin.
   * DSP may satisfy state/county via `stateCounties` instead of flat fields.
   */
  private assertUserAddressRequired(
    roleSlug: string,
    fields: {
      address?: string | null;
      city?: string | null;
      zipCode?: string | null;
      state?: string | null;
      county?: string | null;
      stateCounties?: { state: string; counties?: string[] }[] | null;
    },
  ): void {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
    if (roleSlug === Roles.SUPERADMIN) return;

    if (
      !fields.address?.trim() ||
      !fields.city?.trim() ||
      !fields.zipCode?.trim()
    ) {
      throw new BadRequestException('Address, city, and zip code are required');
    }

    const hasStateCounties =
      Array.isArray(fields.stateCounties) && fields.stateCounties.length > 0;
    if (hasStateCounties) return;

    if (!fields.state?.trim()) {
      throw new BadRequestException('State is required');
    }
  }

  private async saveClientAssignmentsForRole(
    userId: string,
    roleSlug: string,
    clientIds: string[],
  ): Promise<void> {
    if (!clientIds.length) return;

    // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
    if (roleSlug === Roles.RESPONSIBLE_PARTY) {
      await this.responsiblePartyPatientRepository.save(
        clientIds.map((id) => ({
          userId,
          clientId: id,
          accessToSensitiveInformation: false,
        })),
      );
      return;
    }

    await this.caregiverPatientRepository.save(
      clientIds.map((id) => ({
        userId,
        clientId: id,
      })),
    );
  }

  private async ensureDspUnityAdminAssignment(
    roleSlug: string | undefined,
    userId: string,
    orgId: string | undefined,
  ): Promise<void> {
    if (!orgId || roleSlug !== Roles.DSP) return;
    await assignUnityAdminToDsp(
      this.patientRepository,
      this.caregiverPatientRepository,
      orgId,
      userId,
    );
  }

  /** Only SuperAdmin may change an existing user's role. */
  private assertActorCanChangeUserRole(
    actorUser: AuthTokenPayload | undefined,
    currentRoleSlug: string | undefined,
    newRoleSlug: string | undefined,
  ): void {
    if (!newRoleSlug || newRoleSlug === currentRoleSlug) {
      return;
    }

    // Designated Representative accounts keep a fixed role once created.
    if (currentRoleSlug === String(Roles.RESPONSIBLE_PARTY)) {
      throw new ForbiddenException(
        'Designated Representative role cannot be changed',
      );
    }

    if (!actorUser || actorUser.role !== Roles.SUPERADMIN) {
      throw new ForbiddenException('Only SuperAdmin can change user roles');
    }
  }

  async create(createUserDto: CreateUserDto, userInfo: AuthTokenPayload) {
    const { org_id, id: actorUserId } = userInfo;
    const email = normalizeEmail(createUserDto.email);

    if (!org_id) {
      throw new NotFoundException('Organization not found');
    }

    const existingUser = await this.userRepository.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, { email }),
        deletedAt: IsNull(),
      },
    });

    if (existingUser) {
      await this.activityLogger.failure(ACTIVITY_LOGS.CREATE_USER, {
        actorUserId,
        orgId: org_id,
        resource: 'User',
        description: `Failed to create user ${email}: User already exists`,
      });
      throw new ConflictException('User already exists');
    }

    const {
      role: roleSlug,
      clientIds: rowCIds,
      password,
      careAvailability,
      gender,
      dateOfBirth,
      ...rest
    } = createUserDto;

    const clientIds = Array.isArray(rowCIds)
      ? rowCIds
      : rowCIds
        ? [rowCIds]
        : [];

    this.assertClientIdsForRole(roleSlug, clientIds);
    if (createUserDto.allowOneToTwoCare && roleSlug !== 'DSP') {
      throw new BadRequestException('1 to 2 care is only available for DSPs');
    }
    if (
      createUserDto.allowOneToTwoCare !== undefined &&
      ![Roles.ADMIN, Roles.SUPERADMIN].includes(userInfo.role as Roles)
    ) {
      throw new ForbiddenException(
        'Only an admin can change Allow 1 to 2 Care',
      );
    }

    // Fail before any write so a non-DSP user is not left behind.
    if (careAvailability && roleSlug !== 'DSP') {
      throw new BadRequestException('Care availability is only for DSPs');
    }

    const role = await this.roleRepository.findOne({
      where: { slug: roleSlug },
    });

    if (!role) {
      await this.activityLogger.failure(ACTIVITY_LOGS.CREATE_USER, {
        actorUserId,
        orgId: org_id,
        resource: 'User',
        description: `Failed to create user ${createUserDto.email}: Role '${roleSlug}' not found`,
      });
      throw new NotFoundException(
        `Role '${roleSlug}' not found. Please provide a valid role slug (e.g., DSP, CARE_COORDINATOR, ADMIN, SUPERADMIN, or a custom role slug)`,
      );
    }

    const roleId = role.id;

    if (createUserDto.phone) {
      await this.assertUserPhoneAvailable(org_id, createUserDto.phone);
    }

    // Hash password if provided, otherwise leave undefined
    const hashedPassword = password
      ? await bcrypt.hash(password, 10)
      : undefined;

    const location = resolveUserLocationFields({
      state: rest.state,
      county: rest.county,
      stateCounties: rest.stateCounties,
    });

    this.assertUserAddressRequired(roleSlug, {
      address: rest.address,
      city: rest.city,
      zipCode: rest.zipCode,
      state: location.state,
      county: location.county,
      stateCounties: location.stateCounties,
    });

    assertDspDemographicsRequired(roleSlug, { gender, dateOfBirth });

    const newUser = this.userRepository.create({
      ...rest,
      ...resolveDspProfileFieldsForWrite(roleSlug, { gender, dateOfBirth }),
      email,
      password: hashedPassword,
      roleId,
      state: location.state,
      county: location.county,
      stateCounties: location.stateCounties,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });

    const user = await this.userRepository.save(newUser);

    await this.saveClientAssignmentsForRole(user.id, roleSlug, clientIds);
    await this.ensureDspUnityAdminAssignment(roleSlug, user.id, org_id);

    await this.userOrgRepository.save({
      orgId: org_id,
      userId: user.id,
    });

    // Runs after the org link because the care service looks the user up by org.
    // Not transactional: on failure the new user is soft-deleted and the error rethrown.
    if (careAvailability) {
      await writeCareAfterUserCreate(
        {
          replace: async (userId, dto) => {
            await this.careAvailabilityService.replaceForUser(
              org_id,
              userId,
              dto as unknown as UpsertCareAvailabilityDto,
            );
          },
          removeUser: async (userId) => {
            await this.remove(userId, userInfo);
          },
        },
        {
          userId: user.id,
          roleSlug,
          careAvailability: careAvailability as unknown as Record<
            string,
            unknown
          >,
        },
      );
    }

    await this.activityLogger.success(ACTIVITY_LOGS.CREATE_USER, {
      actorUserId,
      targetUserId: user.id,
      orgId: org_id,
      roleId,
      resource: 'User',
      description: `User ${email} created successfully`,
    });

    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        org_id,
        'USER',
        TriggerType.CREATION,
        user as unknown as Record<string, unknown>,
      ),
    );

    return this.userRepository.findOne({
      select: ['id', 'firstName', 'lastName', 'email', 'phone'],
      where: { id: user.id },
      relations: ['role'],
    });
  }

  async inviteUser(
    createUserDto: CreateUserDto,
    userInfo: AuthTokenPayload,
    origin?: string,
  ) {
    const { org_id, id: actorUserId } = userInfo;
    const email = normalizeEmail(createUserDto.email);

    if (!org_id) {
      throw new NotFoundException('Organization not found');
    }

    // Check if active user exists (excluding soft-deleted users)
    const activeUser = await this.userRepository.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, { email }),
        deletedAt: IsNull(),
      },
    });

    if (activeUser) {
      await this.activityLogger.failure(ACTIVITY_LOGS.CREATE_USER, {
        actorUserId,
        orgId: org_id,
        resource: 'User',
        description: `Failed to invite user ${email}: User already exists`,
      });
      throw new ConflictException('User already exists');
    }

    const { role: roleSlug, clientIds: rowCIds } = createUserDto;

    const clientIds = Array.isArray(rowCIds)
      ? rowCIds
      : rowCIds
        ? [rowCIds]
        : [];

    this.assertClientIdsForRole(roleSlug, clientIds);
    if (createUserDto.allowOneToTwoCare && roleSlug !== 'DSP') {
      throw new BadRequestException('1 to 2 care is only available for DSPs');
    }
    if (
      createUserDto.allowOneToTwoCare !== undefined &&
      ![Roles.ADMIN, Roles.SUPERADMIN].includes(userInfo.role as Roles)
    ) {
      throw new ForbiddenException(
        'Only an admin can change Allow 1 to 2 Care',
      );
    }

    const role = await this.roleRepository.findOne({
      where: { slug: roleSlug },
    });

    if (!role) {
      await this.activityLogger.failure(ACTIVITY_LOGS.CREATE_USER, {
        actorUserId,
        orgId: org_id,
        resource: 'User',
        description: `Failed to invite user ${email}: Role '${roleSlug}' not found`,
      });
      throw new NotFoundException(
        `Role '${roleSlug}' not found. Please provide a valid role slug (e.g., DSP, CARE_COORDINATOR, ADMIN, SUPERADMIN, or a custom role slug)`,
      );
    }

    const roleId = role.id;

    if (createUserDto.phone) {
      await this.assertUserPhoneAvailable(org_id, createUserDto.phone);
    }

    const location = resolveUserLocationFields({
      state: createUserDto.state,
      county: createUserDto.county,
      stateCounties: createUserDto.stateCounties,
    });

    this.assertUserAddressRequired(roleSlug, {
      address: createUserDto.address,
      city: createUserDto.city,
      zipCode: createUserDto.zipCode,
      state: location.state,
      county: location.county,
      stateCounties: location.stateCounties,
    });

    assertDspDemographicsRequired(roleSlug, {
      gender: createUserDto.gender,
      dateOfBirth: createUserDto.dateOfBirth,
    });

    const newUser = this.userRepository.create({
      firstName: createUserDto.firstName,
      lastName: createUserDto.lastName,
      email,
      phone: createUserDto.phone,
      address: createUserDto.address ?? null,
      city: createUserDto.city ?? null,
      zipCode: createUserDto.zipCode ?? null,
      state: location.state,
      county: location.county,
      stateCounties: location.stateCounties,
      allowOneToTwoCare:
        roleSlug === 'DSP' && createUserDto.allowOneToTwoCare === true,
      authProvider: createUserDto.authProvider,
      roleId,
      status: UserStatus.INVITED,
      createdBy: actorUserId,
      updatedBy: actorUserId,
      ...resolveDspProfileFieldsForWrite(roleSlug, {
        gender: createUserDto.gender,
        dateOfBirth: createUserDto.dateOfBirth,
      }),
    });

    const user = await this.userRepository.save(newUser);

    // Generate a user-specific invite token after the new user id exists.
    const verificationCode = generateRandomNumber();
    const token = encrypt(
      JSON.stringify({
        id: user.id,
        email,
        verificationCode,
        issuedAt: new Date().toISOString(),
        tokenExpiryDate: addHours(new Date(), INVITE_TOKEN_EXPIRY_HOURS),
      }),
    );
    user.resetPassToken = token;
    await this.userRepository.update(user.id, { resetPassToken: token });

    await this.saveClientAssignmentsForRole(user.id, roleSlug, clientIds);
    await this.ensureDspUnityAdminAssignment(roleSlug, user.id, org_id);

    // Link user to organization
    await this.userOrgRepository.save({
      orgId: org_id,
      userId: user.id,
    });

    // Send invite email
    const name = combineName({ names: [user.firstName, user.lastName] });
    const roleName = role?.name || roleSlug || 'User';
    const encodedToken = encodeURIComponent(token);
    const setPasswordLink = `${resolveEmailBaseUrl(origin)}/set-password/${encodedToken}`;

    try {
      await this.mailService.sendInviteMail(
        email,
        name,
        roleName,
        verificationCode.toString(),
        setPasswordLink,
      );
    } catch (error) {
      await this.activityLogger.failure(ACTIVITY_LOGS.CREATE_USER, {
        actorUserId,
        orgId: org_id,
        resource: 'User',
        description: `Failed to send invite email to ${email}: ${error.message}`,
      });
      throw error;
    }

    // Log activity
    await this.activityLogger.success(ACTIVITY_LOGS.CREATE_USER, {
      actorUserId,
      targetUserId: user.id,
      orgId: org_id,
      roleId,
      resource: 'User',
      description: `User ${email} invited successfully`,
    });

    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        org_id,
        'USER',
        TriggerType.CREATION,
        user as unknown as Record<string, unknown>,
      ),
    );

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: role,
    };
  }

  async reinviteUser(
    userId: string,
    actorUserId: string,
    orgId: string,
    origin?: string,
  ) {
    // 1. Fetch user
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['role'],
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        status: true,
        resetPassToken: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // 2. Validate status — only INVITED users can be re-invited
    if (user.status !== UserStatus.INVITED) {
      throw new ForbiddenException(
        `Cannot re-invite a user with status "${user.status}". Only users with INVITED status can be re-invited.`,
      );
    }

    // 3. Allow another invite after 5 minutes. The new token replaces the old link.
    if (user.resetPassToken) {
      const decryptedToken = decrypt(user.resetPassToken);
      if (decryptedToken) {
        try {
          const { tokenExpiryDate, issuedAt } = JSON.parse(decryptedToken) as {
            tokenExpiryDate?: string;
            issuedAt?: string;
          };
          const remainingMs = reinviteCooldownRemainingMs(
            tokenExpiryDate ?? '',
            Date.now(),
            issuedAt,
          );
          if (remainingMs > 0) {
            throw new ForbiddenException({
              message: 'Please wait 5 minutes before sending another invite.',
              code: REINVITE_COOLDOWN_CODE,
              retryAt: new Date(Date.now() + remainingMs).toISOString(),
            });
          }
        } catch (error) {
          // If parsing fails, proceed — the token may be corrupted
          if (error instanceof ForbiddenException) throw error;
        }
      }
    }

    // 4. Resolve role
    const role = user.role;
    if (!role) {
      throw new NotFoundException('User role not found');
    }

    // 5. Generate new verification code and token
    const verificationCode = generateRandomNumber();
    const token = encrypt(
      JSON.stringify({
        id: user.id,
        email: user.email,
        verificationCode,
        issuedAt: new Date().toISOString(),
        tokenExpiryDate: addHours(new Date(), INVITE_TOKEN_EXPIRY_HOURS),
      }),
    );

    // 6. Update user with new token (overwrites old one → old link invalidated)
    await this.userRepository.update(userId, { resetPassToken: token });

    // 7. Send invite email
    const name = combineName({ names: [user.firstName, user.lastName] });
    const roleName = role.name || role.slug || 'User';
    const encodedToken = encodeURIComponent(token);
    const setPasswordLink = `${resolveEmailBaseUrl(origin)}/set-password/${encodedToken}`;

    try {
      await this.mailService.sendInviteMail(
        user.email,
        name,
        roleName,
        verificationCode.toString(),
        setPasswordLink,
      );
    } catch (error) {
      await this.activityLogger.failure(ACTIVITY_LOGS.REINVITE_USER, {
        actorUserId,
        orgId: orgId,
        resource: 'User',
        description: `Failed to re-send invite email to ${user.email}: ${error.message}`,
      });
      throw error;
    }

    // 8. Compute inviteSentAt from the new token's expiry
    const newTokenExpiryDate = addHours(new Date(), INVITE_TOKEN_EXPIRY_HOURS);

    // 9. Log activity
    await this.activityLogger.success(ACTIVITY_LOGS.REINVITE_USER, {
      actorUserId,
      targetUserId: user.id,
      orgId: orgId,
      roleId: role.id,
      resource: 'User',
      description: `Re-invite sent to ${user.email}`,
    });

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: role,
      inviteSentAt: new Date().toISOString(),
      inviteExpiresAt: newTokenExpiryDate.toISOString(),
    };
  }

  async findAll(
    user: AuthTokenPayload,
    params: CommonPaginationOptionType & {
      userType?: string;
    },
    columns?: string[],
  ) {
    const { role } = user;
    const orgId = this.ensureOrgId(user);
    const page = Number(
      (params as CommonPaginationOptionType & { options?: { page?: number } })
        .options?.page ??
        params.page ??
        1,
    );
    const limit = Number(
      (params as CommonPaginationOptionType & { options?: { limit?: number } })
        .options?.limit ??
        params.limit ??
        10,
    );
    const skip = (page - 1) * limit;

    if (
      role === Roles.CARE_COORDINATOR &&
      [Roles.CARE_COORDINATOR, Roles.ADMIN, Roles.SUPERADMIN].includes(
        params.userType?.toUpperCase() as Roles,
      )
    ) {
      params.userType = Roles.DSP;
    }

    const defaultColumns = [
      'id',
      'firstName',
      'lastName',
      'email',
      'phone',
      'createdBy',
    ];

    const columnsToSelect = resolveUserReadColumns(defaultColumns, columns);

    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('user.userOrgs', 'userOrg')
      .leftJoinAndSelect('user.caregiverPatients', 'caregiverPatients')
      .leftJoin('caregiverPatients.patient', 'assignedPatient')
      .loadRelationCountAndMap('user.clientCount', 'user.caregiverPatients');

    applyUserVisibilityScopeForActor(queryBuilder, user, orgId);

    // Add role filter if provided
    if (params.userType) {
      queryBuilder.andWhere('role.slug = :userType', {
        userType: params.userType.toUpperCase(),
      });
    }

    if (params.roleId) {
      queryBuilder.andWhere('role.id = :roleId', {
        roleId: params.roleId,
      });
    }

    // Add status filter if provided
    if (params.status) {
      queryBuilder.andWhere('user.status = :status', {
        status: params.status.toUpperCase(),
      });
    }

    // Add DSP filter if provided (filter to show a specific DSP user)
    if (params.dspId) {
      queryBuilder.andWhere('user.id = :dspId', {
        dspId: params.dspId,
      });
    }

    // Omit authenticated user from list + total (admin list/grid; count matches visible rows)
    if (String(params.excludeSelf).toLowerCase() === 'true' && user.id) {
      queryBuilder.andWhere('user.id != :excludeSelfUserId', {
        excludeSelfUserId: user.id,
      });
    }

    if (params.userType?.toUpperCase() === Roles.DSP) {
      applyUserDspListFilters(queryBuilder, { ...params, orgId });
    }

    const searchTerm = params.search?.trim();
    if (searchTerm) {
      const searchPattern = `%${searchTerm}%`;
      queryBuilder.andWhere(
        new Brackets((qb) => {
          this.applyUserListSearchConditions(qb, searchTerm, searchPattern);
        }),
      );
    }

    const isDspList = params.userType?.toUpperCase() === Roles.DSP;
    let orderByField = 'user.createdAt';
    let sortOrder: 'ASC' | 'DESC' = 'DESC';
    // DSP Management lists are alphabetized (first name, then last name) by default.
    let secondaryOrderByField: string | null = null;
    if (isDspList) {
      orderByField = 'user.firstName';
      secondaryOrderByField = 'user.lastName';
      sortOrder = 'ASC';
    }
    if (params.sortColumn && params.sortOrder) {
      secondaryOrderByField = null;
      const allowedSortColumn = resolveListSortColumn(
        params.sortColumn,
        USER_LIST_SORT_COLUMNS,
        'createdAt',
      );
      const resolvedSortOrder = resolveListSortOrder(params.sortOrder, 'DESC');
      let orderByTable = 'user';
      let resolvedSortColumn = allowedSortColumn;
      if (allowedSortColumn === 'role') {
        orderByTable = 'role';
        resolvedSortColumn = 'name';
      }
      orderByField = `${orderByTable}.${resolvedSortColumn}`;
      sortOrder = resolvedSortOrder;
    }

    // Step 1: Get paginated user IDs with GROUP BY to avoid JOIN row expansion
    // truncating one-to-many relations (caregiverPatients, userOrgs) under LIMIT.
    // Wrap the grouped/ordered query in a subquery before OFFSET/LIMIT — TypeORM
    // applies skip/take before GROUP BY on the outer builder, returning every row.
    const idsInnerQuery = queryBuilder
      .clone()
      .select('user.id', 'user_id')
      .addSelect(orderByField, 'sort_field')
      .groupBy('user.id')
      .addGroupBy(orderByField)
      .orderBy('sort_field', sortOrder);
    if (secondaryOrderByField) {
      idsInnerQuery
        .addSelect(secondaryOrderByField, 'sort_field_secondary')
        .addGroupBy(secondaryOrderByField)
        .addOrderBy('sort_field_secondary', sortOrder);
    }
    idsInnerQuery.addOrderBy('user.id', 'ASC');

    const countResult = await queryBuilder
      .clone()
      .select('COUNT(DISTINCT user.id)', 'cnt')
      .getRawOne<{ cnt: string }>();
    const count = Number(countResult?.cnt ?? 0);

    const idRows = await this.userRepository.manager
      .createQueryBuilder()
      .select('page.user_id', 'user_id')
      .from(`(${idsInnerQuery.getQuery()})`, 'page')
      .setParameters(idsInnerQuery.getParameters())
      .offset(skip)
      .limit(limit)
      .getRawMany<{ user_id: string }>();
    const userIds: string[] = idRows
      .map((r) => r.user_id)
      .filter((id): id is string => Boolean(id));

    if (userIds.length === 0) {
      return successResponse({
        rows: [],
        total: count,
        page,
        limit,
        hasMore: false,
      });
    }

    // Step 2: Load full entities for those IDs (no skip/take, all relations intact)
    const rowsQuery = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('user.userOrgs', 'userOrg')
      .leftJoinAndSelect('user.caregiverPatients', 'caregiverPatients')
      .leftJoin('caregiverPatients.patient', 'assignedPatient')
      .leftJoinAndSelect(
        'user.responsiblePartyPatients',
        'responsiblePartyPatients',
      )
      .leftJoin('responsiblePartyPatients.patient', 'rpAssignedPatient')
      .loadRelationCountAndMap('user.clientCount', 'user.caregiverPatients')
      .loadRelationCountAndMap(
        'user.responsiblePartyClientCount',
        'user.responsiblePartyPatients',
      )
      .select([
        ...columnsToSelect.map((column) => `user.${column}`),
        'role.slug',
        'role.id',
        'role.name',
        'userOrg.orgId',
      ])
      .addSelect([
        'caregiverPatients.clientId',
        'caregiverPatients.userId',
        'assignedPatient.id',
        'assignedPatient.firstName',
        'assignedPatient.lastName',
        'responsiblePartyPatients.clientId',
        'responsiblePartyPatients.userId',
        'rpAssignedPatient.id',
        'rpAssignedPatient.firstName',
        'rpAssignedPatient.lastName',
      ])
      .where('user.id IN (:...userIds)', { userIds })
      .orderBy(orderByField, sortOrder);
    if (secondaryOrderByField) {
      rowsQuery.addOrderBy(secondaryOrderByField, sortOrder);
    }
    const rows = await rowsQuery.addOrderBy('user.id', 'ASC').getMany();

    for (const row of rows) {
      const withCounts = row as User & {
        clientCount?: number;
        responsiblePartyClientCount?: number;
      };
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
      if (row.role?.slug === Roles.RESPONSIBLE_PARTY) {
        withCounts.clientCount = withCounts.responsiblePartyClientCount ?? 0;
      }
    }

    if (params.userType?.toUpperCase() === Roles.DSP) {
      const currentVisitMap = await this.buildCurrentVisitMap(userIds, orgId);
      for (const user of rows) {
        const visits = currentVisitMap.get(user.id) ?? [];
        (
          user as User & {
            currentVisit: ReturnType<UserService['toCurrentVisitDto']> | null;
            currentVisits: ReturnType<UserService['toCurrentVisitDto']>[];
          }
        ).currentVisit = visits[0] ?? null;
        (
          user as User & {
            currentVisits: ReturnType<UserService['toCurrentVisitDto']>[];
          }
        ).currentVisits = visits;
      }
    }

    return successResponse({
      rows: rows.map((row) =>
        stripSensitiveUserFields(row as unknown as Record<string, unknown>),
      ),
      total: count,
      page,
      limit,
      hasMore: skip + rows.length < count,
    });
  }

  private formatVisitWaitTime(startedAt: Date): string {
    const totalMinutes = Math.max(
      0,
      Math.floor((Date.now() - startedAt.getTime()) / 60000),
    );
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours > 0) {
      return `${hours}h ${String(minutes).padStart(2, '0')}m`;
    }
    return `${minutes}m`;
  }

  private toCurrentVisitDto(
    visit: Visit,
    queuePositionByVisitId: Map<string, number>,
  ) {
    const clientName = visit.patient
      ? combineName({
          names: [visit.patient.firstName, visit.patient.lastName],
        })
      : '';
    const startedAt = visit.startedAt;
    const waitTime = startedAt ? this.formatVisitWaitTime(startedAt) : '';

    return {
      status: visit.status,
      clientName: clientName || 'Client',
      startedAt,
      ...(visit.status === SHIFT_STATUS.PENDING_CLOCKIN
        ? {
            queuePosition:
              queuePositionByVisitId.get(visit.id) ?? visit.queuePosition ?? 1,
          }
        : {}),
      waitTime,
    };
  }

  private async buildCurrentVisitMap(dspIds: string[], orgId: string) {
    const map = new Map<
      string,
      ReturnType<UserService['toCurrentVisitDto']>[]
    >();
    if (dspIds.length === 0) {
      return map;
    }

    const visits = await this.visitRepository
      .createQueryBuilder('visit')
      .leftJoinAndSelect('visit.patient', 'patient')
      .where('visit.dspId IN (:...dspIds)', { dspIds })
      .andWhere('visit.status IN (:...statuses)', {
        statuses: [SHIFT_STATUS.RUNNING, SHIFT_STATUS.PENDING_CLOCKIN],
      })
      .andWhere('visit.endedAt IS NULL')
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.orgId = :orgId', { orgId })
      .orderBy('visit.startedAt', 'ASC')
      .getMany();

    const pendingClientIds = [
      ...new Set(
        visits
          .filter((visit) => visit.status === SHIFT_STATUS.PENDING_CLOCKIN)
          .map((visit) => visit.clientId),
      ),
    ];

    const queuePositionByVisitId = new Map<string, number>();
    if (pendingClientIds.length > 0) {
      const pendingVisits = await this.visitRepository
        .createQueryBuilder('visit')
        .where('visit.clientId IN (:...pendingClientIds)', {
          pendingClientIds,
        })
        .andWhere('visit.status = :status', {
          status: SHIFT_STATUS.PENDING_CLOCKIN,
        })
        .andWhere('visit.deletedAt IS NULL')
        .andWhere('visit.orgId = :orgId', { orgId })
        .orderBy('visit.startedAt', 'ASC')
        .getMany();

      const pendingByClient = new Map<string, Visit[]>();
      for (const visit of pendingVisits) {
        const clientVisits = pendingByClient.get(visit.clientId) ?? [];
        clientVisits.push(visit);
        pendingByClient.set(visit.clientId, clientVisits);
      }

      for (const clientVisits of pendingByClient.values()) {
        clientVisits.forEach((visit, index) => {
          queuePositionByVisitId.set(visit.id, index + 1);
        });
      }
    }

    for (const visit of visits) {
      const dto = this.toCurrentVisitDto(visit, queuePositionByVisitId);
      const existing = map.get(visit.dspId) ?? [];
      existing.push(dto);
      map.set(visit.dspId, existing);
    }

    return map;
  }

  findAllAsOptions(user: AuthTokenPayload, userType?: string, status?: string) {
    const { org_id } = user;

    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('user.userOrgs', 'userOrg')
      .where('userOrg.orgId = :orgId', { orgId: org_id })
      .select([
        'user.id',
        'user.firstName',
        'user.lastName',
        'user.email',
        'user.status',
        'role.slug',
      ]);

    // Filter by user type if provided
    if (userType) {
      queryBuilder.andWhere('role.slug = :userType', {
        userType: userType.toUpperCase(),
      });
    }

    if (status) {
      queryBuilder.andWhere('user.status = :status', {
        status: status.toUpperCase(),
      });
    }

    return queryBuilder.getMany();
  }

  async findOne(
    id: string,
    actor: AuthTokenPayload,
    columns?: string | string[],
  ) {
    const orgId = this.ensureOrgId(actor);

    const defaultColumns = [
      'id',
      'firstName',
      'lastName',
      'email',
      'status',
      'phone',
      'address',
      'city',
      'zipCode',
      'state',
      'county',
      'stateCounties',
      'gender',
      'dateOfBirth',
      'mustChangePassword',
      'allowOneToTwoCare',
    ];

    const columnsToSelect = resolveUserReadColumns(defaultColumns, columns);
    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('user.userOrgs', 'userOrg')
      .leftJoinAndSelect('user.caregiverPatients', 'caregiverPatients')
      .leftJoinAndSelect(
        'user.responsiblePartyPatients',
        'responsiblePartyPatients',
      )
      .where('user.id = :id', { id })
      .select([
        ...columnsToSelect.map((column) => `user.${column}`),
        'role.slug',
        'role.id',
        'role.name',
        'userOrg.orgId',
        'userOrg.clockOutReminderDistanceValue',
        'userOrg.clockOutReminderDistanceUnit',
        'userOrg.clockOutReminderHours',
        'caregiverPatients.clientId',
        'responsiblePartyPatients.clientId',
      ]);

    applyUserVisibilityScopeForActor(queryBuilder, actor, orgId);

    const user = await queryBuilder.getOne();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const { caregiverPatients, responsiblePartyPatients, userOrgs, ...rest } =
      user;
    const orgMembership = userOrgs?.[0];
    const isResponsibleParty =
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
      rest.role?.slug === Roles.RESPONSIBLE_PARTY;
    const responseData = stripSensitiveUserFields({
      ...rest,
      clientIds: isResponsibleParty
        ? responsiblePartyPatients?.map((link) => link.clientId) || []
        : caregiverPatients?.map(
            (caregiverPatient) => caregiverPatient.clientId,
          ) || [],
      clockOutReminderDistanceValue:
        orgMembership?.clockOutReminderDistanceValue ?? null,
      clockOutReminderDistanceUnit:
        orgMembership?.clockOutReminderDistanceUnit ?? null,
      clockOutReminderHours: orgMembership?.clockOutReminderHours ?? null,
    });

    return responseData;
  }

  /**
   * Ensures the user row exists (not soft-deleted) and may use JWT-protected APIs.
   * Called from refresh-token (and other explicit checks) so deleted/inactive users cannot keep a session.
   */
  async assertUserEligibleForJwt(userId: string): Promise<void> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: ['id', 'status'],
    });
    if (!user) {
      throw new UnauthorizedException('User not found or has been removed');
    }
    if (user.status === UserStatus.INACTIVE) {
      throw new UnauthorizedException('Account is inactive');
    }
  }

  async findMany(
    ids: string[],
    actor: AuthTokenPayload,
    columns?: string | string[],
  ) {
    const orgId = this.ensureOrgId(actor);
    const normalizedIds = Array.isArray(ids) ? ids : ids ? [ids] : [];
    if (normalizedIds.length === 0) {
      return [];
    }

    const defaultColumns = ['id', 'firstName', 'lastName', 'email', 'status'];
    const columnsToSelect = resolveUserReadColumns(defaultColumns, columns);
    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('user.userOrgs', 'userOrg')
      .where('user.id IN (:...ids)', { ids: normalizedIds })
      .select([
        ...columnsToSelect.map((column) => `user.${column}`),
        'role.slug',
        'role.id',
        'role.name',
        'userOrg.orgId',
      ]);

    applyUserVisibilityScopeForActor(queryBuilder, actor, orgId);

    const users = await queryBuilder.getMany();

    return users.map((row) =>
      stripSensitiveUserFields(row as unknown as Record<string, unknown>),
    );
  }

  async findDSPClients(id: string, actor: AuthTokenPayload) {
    await this.ensureDspInOrg(this.ensureOrgId(actor), id);

    const dspClients = await this.caregiverPatientRepository.find({
      select: ['clientId'],
      where: {
        userId: id,
      },
    });

    const dspClientIds = dspClients.map((client) => client.clientId);

    const responseData = {
      clientIds: dspClientIds,
    };

    return responseData;
  }

  async assignClient(
    assignClientDto: { dspId: string; clientIds: string[] },
    actor: AuthTokenPayload,
  ) {
    const orgId = this.ensureOrgId(actor);
    const { dspId, clientIds } = assignClientDto;

    await this.ensureDspInOrg(orgId, dspId);

    const requestedClientIds = [
      ...new Set((clientIds ?? []).filter((clientId) => clientId?.trim())),
    ];
    if (requestedClientIds.length > 0) {
      await this.ensureClientsInOrg(orgId, requestedClientIds);
    }

    const assignedClients = await this.caregiverPatientRepository.find({
      select: ['clientId'],
      where: {
        userId: dspId,
      },
    });
    const assignedClientIds = assignedClients.map((client) => client.clientId);

    const newClientIds =
      clientIds?.filter((id) => !assignedClientIds.includes(id)) || [];
    const deletedClientIds =
      assignedClientIds.filter((id) => !clientIds?.includes(id)) || [];

    //add new assigned clients
    if (newClientIds && newClientIds.length > 0) {
      const caregiverPatientPayload = newClientIds.map((id) => ({
        userId: dspId,
        clientId: id,
      }));
      await this.caregiverPatientRepository.save(caregiverPatientPayload);
    }

    if (deletedClientIds && deletedClientIds.length > 0) {
      await softRemoveCaregiverLinksForPairs(
        this.caregiverPatientRepository,
        dspId,
        deletedClientIds,
        null,
      );
    }

    const dspOrgLinks = await this.userOrgRepository.find({
      where: { userId: dspId },
    });
    for (const orgLink of dspOrgLinks) {
      await this.ensureDspUnityAdminAssignment(Roles.DSP, dspId, orgLink.orgId);
    }

    await this.notificationService.saveAndEmitNotification(dspId, {
      event: NotificatinEvent.CLIENT_ASSIGNED,
      title: 'Client Assigned',
      message: 'You have been assigned new client',
    });

    return successResponse(null, 'Clients assigned successfully');
  }

  private ensureOrgId(userInfo: AuthTokenPayload): string {
    if (!userInfo.org_id) {
      throw new UnauthorizedException('Organization context is required');
    }
    return userInfo.org_id;
  }

  private ensureUserId(userInfo: AuthTokenPayload): string {
    if (!userInfo.id) {
      throw new UnauthorizedException('Invalid session');
    }
    return userInfo.id;
  }

  async findOrgIdsForUser(userId: string): Promise<string[]> {
    const memberships = await this.userOrgRepository.find({
      where: { userId },
      select: ['orgId'],
    });
    return memberships.map((row) => row.orgId);
  }

  private async ensureSelfInOrg(userId: string, orgId: string): Promise<void> {
    const membership = await this.userOrgRepository.findOne({
      where: { userId, orgId },
      select: ['userId', 'orgId'],
    });

    if (!membership) {
      throw new ForbiddenException('User profile is not available');
    }
  }

  private toSelfProfileResponse(user: User) {
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      state: user.state,
      county: user.county,
      stateCounties: user.stateCounties,
      twoFactorEnabled: user.twoFactorEnabled,
      allowOneToTwoCare: user.allowOneToTwoCare,
      preferredLanguage: normalizePreferredLanguage(user.preferredLanguage),
      preferredTimezone: user.preferredTimezone,
      preferredCommunicationMethod: user.preferredCommunicationMethod,
      uiScaleDesktop: user.uiScaleDesktop,
      uiScaleMobile: user.uiScaleMobile,
      welcomePreferencesCompletedAt: user.welcomePreferencesCompletedAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      joinedAt: user.activatedAt ?? user.createdAt,
      privacyPolicyUrl: resolvePrivacyPolicyUrl(),
      role: user.role
        ? {
            id: user.role.id,
            name: user.role.name,
            slug: user.role.slug,
          }
        : null,
    };
  }

  async getSelfProfile(userInfo: AuthTokenPayload) {
    const userId = this.ensureUserId(userInfo);
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureSelfInOrg(userId, orgId);

    const user = await this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.id = :userId', { userId })
      .andWhere('user.deletedAt IS NULL')
      .select([
        'user.id',
        'user.firstName',
        'user.lastName',
        'user.email',
        'user.phone',
        'user.state',
        'user.county',
        'user.stateCounties',
        'user.twoFactorEnabled',
        'user.allowOneToTwoCare',
        'user.preferredLanguage',
        'user.preferredTimezone',
        'user.preferredCommunicationMethod',
        'user.uiScaleDesktop',
        'user.uiScaleMobile',
        'user.welcomePreferencesCompletedAt',
        'user.createdAt',
        'user.updatedAt',
        'user.activatedAt',
        'role.id',
        'role.name',
        'role.slug',
      ])
      .getOne();

    if (!user) {
      throw new NotFoundException('User profile not found');
    }

    return this.toSelfProfileResponse(user);
  }

  async updateSelfProfile(
    userInfo: AuthTokenPayload,
    dto: UpdateSelfProfileDto,
  ) {
    const userId = this.ensureUserId(userInfo);
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureSelfInOrg(userId, orgId);
    await this.assertUserPhoneAvailable(orgId, dto.phone, userId);

    const location = resolveUserLocationFields({
      state: dto.state,
      county: dto.county,
    });

    await this.userRepository.update(userId, {
      firstName: dto.firstName.trim(),
      lastName: dto.lastName.trim(),
      phone: dto.phone.trim(),
      state: location.state,
      county: location.county,
      stateCounties: location.stateCounties,
      updatedBy: userId,
    });

    return this.getSelfProfile(userInfo);
  }

  async updateSelfSecuritySettings(
    userInfo: AuthTokenPayload,
    dto: UpdateSecuritySettingsDto,
  ) {
    const userId = this.ensureUserId(userInfo);
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureSelfInOrg(userId, orgId);

    const updatePayload: Partial<User> = {
      twoFactorEnabled: dto.twoFactorEnabled,
      updatedBy: userId,
    };

    if (!dto.twoFactorEnabled) {
      updatePayload.loginOtpToken = null;
    }

    await this.userRepository.update(userId, updatePayload);

    return { twoFactorEnabled: dto.twoFactorEnabled };
  }

  async updateSelfLanguagePreference(
    userInfo: AuthTokenPayload,
    dto: UpdateLanguagePreferenceDto,
  ) {
    const userId = this.ensureUserId(userInfo);
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureSelfInOrg(userId, orgId);

    const preferredLanguage = normalizePreferredLanguage(dto.preferredLanguage);

    await this.userRepository.update(userId, {
      preferredLanguage,
      updatedBy: userId,
    });

    return { preferredLanguage };
  }

  async updateSelfDisplayPreferences(
    userInfo: AuthTokenPayload,
    dto: UpdateDisplayPreferencesDto,
  ) {
    const userId = this.ensureUserId(userInfo);
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureSelfInOrg(userId, orgId);

    const hasTimezone = dto.preferredTimezone !== undefined;
    const hasDesktopScale = dto.uiScaleDesktop !== undefined;
    const hasMobileScale = dto.uiScaleMobile !== undefined;

    if (!hasTimezone && !hasDesktopScale && !hasMobileScale) {
      throw new BadRequestException(
        'At least one display preference is required',
      );
    }

    if (hasTimezone) {
      this.assertValidTimezone(dto.preferredTimezone!);
    }
    if (hasDesktopScale && !UI_SCALE_VALUES.includes(dto.uiScaleDesktop!)) {
      throw new BadRequestException(
        `Invalid desktop UI scale: ${dto.uiScaleDesktop}`,
      );
    }
    if (hasMobileScale && !UI_SCALE_VALUES.includes(dto.uiScaleMobile!)) {
      throw new BadRequestException(
        `Invalid mobile UI scale: ${dto.uiScaleMobile}`,
      );
    }

    const updatePayload: Partial<User> = { updatedBy: userId };
    if (hasTimezone) {
      updatePayload.preferredTimezone = dto.preferredTimezone!;
    }
    if (hasDesktopScale) {
      updatePayload.uiScaleDesktop = dto.uiScaleDesktop!;
    }
    if (hasMobileScale) {
      updatePayload.uiScaleMobile = dto.uiScaleMobile!;
    }

    await this.userRepository.update(userId, updatePayload);

    const updatedProfile = await this.getSelfProfile(userInfo);
    return {
      preferredTimezone: updatedProfile.preferredTimezone,
      uiScaleDesktop: updatedProfile.uiScaleDesktop,
      uiScaleMobile: updatedProfile.uiScaleMobile,
    };
  }

  async updateSelfCommunicationPreferences(
    userInfo: AuthTokenPayload,
    dto: UpdateCommunicationPreferencesDto,
  ) {
    const userId = this.ensureUserId(userInfo);
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureSelfInOrg(userId, orgId);

    const method = dto.preferredCommunicationMethod;
    if (
      !(PREFERRED_COMMUNICATION_METHODS as readonly string[]).includes(method)
    ) {
      throw new BadRequestException('Invalid preferred communication method');
    }

    const updatePayload: Partial<User> = {
      preferredCommunicationMethod: method,
      updatedBy: userId,
    };

    if (method === 'email') {
      if (!dto.email?.trim()) {
        throw new BadRequestException('Email is required');
      }
      const email = normalizeEmail(dto.email);
      await this.assertUserEmailAvailable(email, userId);
      updatePayload.email = email;
    } else {
      if (!dto.phone?.trim()) {
        throw new BadRequestException('Phone number is required');
      }
      await this.assertUserPhoneAvailable(orgId, dto.phone, userId);
      updatePayload.phone = dto.phone.trim();
    }

    await this.userRepository.update(userId, updatePayload);

    return this.getSelfProfile(userInfo);
  }

  async completeSelfWelcomePreferences(
    userInfo: AuthTokenPayload,
    dto: CompleteWelcomePreferencesDto,
  ) {
    const userId = this.ensureUserId(userInfo);
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureSelfInOrg(userId, orgId);

    const hasDesktopScale = dto.uiScaleDesktop !== undefined;
    const hasMobileScale = dto.uiScaleMobile !== undefined;

    if (!hasDesktopScale && !hasMobileScale) {
      throw new BadRequestException(
        'At least one UI scale preference is required',
      );
    }

    if (hasDesktopScale && !UI_SCALE_VALUES.includes(dto.uiScaleDesktop!)) {
      throw new BadRequestException(
        `Invalid desktop UI scale: ${dto.uiScaleDesktop}`,
      );
    }
    if (hasMobileScale && !UI_SCALE_VALUES.includes(dto.uiScaleMobile!)) {
      throw new BadRequestException(
        `Invalid mobile UI scale: ${dto.uiScaleMobile}`,
      );
    }

    const preferredLanguage = normalizePreferredLanguage(dto.preferredLanguage);
    const updatePayload: Partial<User> = {
      preferredLanguage,
      welcomePreferencesCompletedAt: new Date(),
      updatedBy: userId,
    };

    if (hasDesktopScale) {
      updatePayload.uiScaleDesktop = dto.uiScaleDesktop!;
    }
    if (hasMobileScale) {
      updatePayload.uiScaleMobile = dto.uiScaleMobile!;
    }

    await this.userRepository.update(userId, updatePayload);

    return this.getSelfProfile(userInfo);
  }

  private assertValidTimezone(timezone: string): void {
    const zone = moment.tz.zone(timezone);
    if (!zone || zone.name !== timezone) {
      throw new BadRequestException(`Invalid timezone: ${timezone}`);
    }
  }

  private async assertUserPhoneAvailable(
    orgId: string,
    phone: string,
    excludeUserId?: string,
  ): Promise<void> {
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      return;
    }

    const qb = this.userRepository
      .createQueryBuilder('user')
      .innerJoin('user.userOrgs', 'userOrg')
      .where('userOrg.orgId = :orgId', { orgId })
      .andWhere('user.deletedAt IS NULL')
      .andWhere(
        "REGEXP_REPLACE(user.phone, '[^0-9]', '', 'g') = :normalizedPhone",
        { normalizedPhone },
      );

    if (excludeUserId) {
      qb.andWhere('user.id != :excludeUserId', { excludeUserId });
    }

    const existing = await qb.select(['user.id']).getOne();
    if (existing) {
      throw new ConflictException(USER_PHONE_DUPLICATE_MESSAGE);
    }
  }

  private async assertUserEmailAvailable(
    email: string,
    excludeUserId?: string,
  ): Promise<void> {
    const existing = await this.userRepository.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, { email }),
        deletedAt: IsNull(),
      },
      select: ['id'],
    });

    if (existing && existing.id !== excludeUserId) {
      throw new ConflictException(USER_EMAIL_DUPLICATE_MESSAGE);
    }
  }

  async checkUserPhoneAvailable(
    phone: string,
    userInfo: AuthTokenPayload,
    excludeUserId?: string,
  ) {
    const orgId = this.ensureOrgId(userInfo);
    try {
      await this.assertUserPhoneAvailable(orgId, phone, excludeUserId);
      return successResponse(
        { available: true },
        'Phone number is available for user assignment',
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        return successResponse(
          { available: false },
          USER_PHONE_DUPLICATE_MESSAGE,
        );
      }
      throw error;
    }
  }

  /** @deprecated Use checkUserPhoneAvailable */
  async checkDspPhoneAvailable(
    phone: string,
    userInfo: AuthTokenPayload,
    excludeUserId?: string,
  ) {
    return this.checkUserPhoneAvailable(phone, userInfo, excludeUserId);
  }

  private async ensureDspInOrg(orgId: string, dspUserId: string) {
    const dsp = await this.userRepository
      .createQueryBuilder('user')
      .leftJoin('user.role', 'role')
      .leftJoin('user.userOrgs', 'userOrg')
      .where('user.id = :dspUserId', { dspUserId })
      .andWhere('userOrg.orgId = :orgId', { orgId })
      .andWhere('role.slug = :dspRole', { dspRole: Roles.DSP })
      .andWhere('user.deletedAt IS NULL')
      .select(['user.id', 'user.firstName', 'user.lastName'])
      .getOne();

    if (!dsp) {
      throw new NotFoundException('DSP user not found in your organization');
    }

    return dsp;
  }

  private async ensureClientsInOrg(
    orgId: string,
    clientIds: string[],
  ): Promise<void> {
    if (!clientIds.length) return;

    const rows = await this.patientRepository.find({
      where: { id: In(clientIds), orgId },
      select: ['id'],
    });

    if (rows.length !== clientIds.length) {
      throw new BadRequestException(
        'One or more clients were not found in this organization',
      );
    }
  }

  private async ensureFileInOrg(orgId: string, fileId?: string | null) {
    if (!fileId) return;

    const file = await this.fileRecordRepository.findOne({
      where: { id: fileId, orgId, deletedAt: IsNull() },
      select: ['id', 'orgId'],
    });

    if (!file) {
      throw new NotFoundException(
        'Supporting document was not found in your organization',
      );
    }
  }

  private ensureValidDateRange(submissionDate: string, expirationDate: string) {
    if (
      new Date(expirationDate).getTime() < new Date(submissionDate).getTime()
    ) {
      throw new BadRequestException(
        'Expiration date must be on or after submission date',
      );
    }
  }

  /**
   * Matches single fields, full "first last" string, and multi-word queries
   * where tokens map to first + last name (e.g. "test dsp" → first=test, last=dsp).
   */
  private applyUserListSearchConditions(
    qb: WhereExpressionBuilder,
    searchTerm: string,
    searchPattern: string,
  ) {
    qb.where('user.firstName ILIKE :search', { search: searchPattern })
      .orWhere('user.lastName ILIKE :search', { search: searchPattern })
      .orWhere(
        "TRIM(CONCAT(COALESCE(user.firstName, ''), ' ', COALESCE(user.lastName, ''))) ILIKE :search",
        { search: searchPattern },
      )
      .orWhere('user.email ILIKE :search', { search: searchPattern })
      .orWhere('user.phone ILIKE :search', { search: searchPattern });

    const nameParts = searchTerm.split(/\s+/).filter(Boolean);
    if (nameParts.length >= 2) {
      const searchFirstPart = `%${nameParts[0]}%`;
      const searchLastPart = `%${nameParts[nameParts.length - 1]}%`;
      qb.orWhere(
        new Brackets((nameQb) => {
          nameQb
            .where(
              'user.firstName ILIKE :searchFirstPart AND user.lastName ILIKE :searchLastPart',
              { searchFirstPart, searchLastPart },
            )
            .orWhere(
              'user.firstName ILIKE :searchLastPart AND user.lastName ILIKE :searchFirstPart',
              { searchFirstPart, searchLastPart },
            );
        }),
      );
    }
  }

  /**
   * One list row per DSP. A name match returns every certification for that
   * DSP. A description match returns only the certifications that match, so a
   * search for "CPR" does not include that DSP's other records.
   */
  private applyCertificationLicenseScope(
    query: SelectQueryBuilder<UserCertificationLicense>,
    orgId: string,
    params: CommonPaginationOptionType,
  ) {
    query
      .leftJoin('item.dspUser', 'dspUser')
      .where('item.orgId = :orgId', { orgId })
      .andWhere('item.deletedAt IS NULL');

    if (params.dspId) {
      query.andWhere('item.dspUserId = :dspId', { dspId: params.dspId });
    }

    const search = params.search?.trim();
    if (search) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('item.description ILIKE :search', {
            search: `%${search}%`,
          })
            .orWhere('dspUser.firstName ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere('dspUser.lastName ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere(
              "CONCAT(dspUser.firstName, ' ', dspUser.lastName) ILIKE :search",
              { search: `%${search}%` },
            );
        }),
      );
    }

    return query;
  }

  async listCertificationLicenses(
    userInfo: AuthTokenPayload,
    params: CommonPaginationOptionType,
  ) {
    const orgId = this.ensureOrgId(userInfo);
    const page = Number(params.page) || 1;
    const limit = Number(params.limit) || 10;
    const skip = (page - 1) * limit;

    const filtered = this.applyCertificationLicenseScope(
      this.userCertificationLicenseRepository.createQueryBuilder('item'),
      orgId,
      params,
    );

    const countResult = await filtered
      .clone()
      .select('COUNT(DISTINCT item.dspUserId)', 'cnt')
      .getRawOne<{ cnt: string }>();
    const total = Number(countResult?.cnt ?? 0);

    // TypeORM applies skip/take before GROUP BY, so page the grouped DSP ids
    // through a subquery. Order on the outer query so the page stays stable.
    const idsInnerQuery = filtered
      .clone()
      .select('item.dspUserId', 'dsp_user_id')
      .addSelect('MIN(dspUser.lastName)', 'last_name')
      .addSelect('MIN(dspUser.firstName)', 'first_name')
      .groupBy('item.dspUserId')
      .orderBy('last_name', 'ASC')
      .addOrderBy('first_name', 'ASC')
      .addOrderBy('item.dspUserId', 'ASC');

    const idRows = await this.userCertificationLicenseRepository.manager
      .createQueryBuilder()
      .select('page.dsp_user_id', 'dsp_user_id')
      .addSelect('page.last_name', 'last_name')
      .addSelect('page.first_name', 'first_name')
      .from(`(${idsInnerQuery.getQuery()})`, 'page')
      .setParameters(idsInnerQuery.getParameters())
      .orderBy('page.last_name', 'ASC')
      .addOrderBy('page.first_name', 'ASC')
      .addOrderBy('page.dsp_user_id', 'ASC')
      .offset(skip)
      .limit(limit)
      .getRawMany<{ dsp_user_id: string }>();

    const dspIds = idRows
      .map((row) => row.dsp_user_id)
      .filter((id): id is string => Boolean(id));

    if (dspIds.length === 0) {
      return successResponse(
        {
          rows: [],
          total,
          page,
          limit,
          hasMore: false,
        },
        'Certification and license rows fetched successfully',
      );
    }

    const items = await this.applyCertificationLicenseScope(
      this.userCertificationLicenseRepository.createQueryBuilder('item'),
      orgId,
      params,
    )
      .andWhere('item.dspUserId IN (:...dspIds)', { dspIds })
      .orderBy('item.expirationDate', 'ASC')
      .addOrderBy('item.createdAt', 'DESC')
      .select([
        'item.id',
        'item.orgId',
        'item.dspUserId',
        'item.submissionDate',
        'item.description',
        'item.supportingFileId',
        'item.expirationDate',
        'item.createdAt',
        'item.updatedAt',
        'dspUser.id',
        'dspUser.firstName',
        'dspUser.lastName',
      ])
      .getMany();

    const certificationsByDsp = new Map<string, UserCertificationLicense[]>();
    for (const item of items) {
      const existing = certificationsByDsp.get(item.dspUserId) ?? [];
      existing.push(item);
      certificationsByDsp.set(item.dspUserId, existing);
    }

    const rows = dspIds.map((dspUserId) => {
      const certifications = certificationsByDsp.get(dspUserId) ?? [];
      const dspUser = certifications[0]?.dspUser;
      return {
        dspUserId,
        dspUser: dspUser
          ? {
              id: dspUser.id,
              firstName: dspUser.firstName,
              lastName: dspUser.lastName,
            }
          : null,
        certificationCount: certifications.length,
        certifications,
      };
    });

    return successResponse(
      {
        rows,
        total,
        page,
        limit,
        hasMore: skip + rows.length < total,
      },
      'Certification and license rows fetched successfully',
    );
  }

  async createCertificationLicense(
    userInfo: AuthTokenPayload,
    dto: CreateUserCertificationLicenseDto,
  ) {
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureDspInOrg(orgId, dto.dspUserId);
    await this.ensureFileInOrg(orgId, dto.supportingFileId);
    this.ensureValidDateRange(dto.submissionDate, dto.expirationDate);

    const row = this.userCertificationLicenseRepository.create({
      ...dto,
      orgId,
      description: dto.description.trim(),
      supportingFileId: dto.supportingFileId ?? null,
      createdBy: userInfo.id ?? null,
      updatedBy: userInfo.id ?? null,
    });

    const saved = await this.userCertificationLicenseRepository.save(row);
    return successResponse(
      saved,
      'Certification or license row created successfully',
    );
  }

  async updateCertificationLicense(
    id: string,
    userInfo: AuthTokenPayload,
    dto: UpdateUserCertificationLicenseDto,
  ) {
    const orgId = this.ensureOrgId(userInfo);
    const existing = await this.userCertificationLicenseRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });

    if (!existing) {
      throw new NotFoundException('Certification or license row not found');
    }

    const nextDspUserId = dto.dspUserId ?? existing.dspUserId;
    const nextSubmissionDate = dto.submissionDate ?? existing.submissionDate;
    const nextExpirationDate = dto.expirationDate ?? existing.expirationDate;
    const nextSupportingFileId =
      dto.supportingFileId === undefined
        ? existing.supportingFileId
        : dto.supportingFileId || null;

    await this.ensureDspInOrg(orgId, nextDspUserId);
    await this.ensureFileInOrg(orgId, nextSupportingFileId);
    this.ensureValidDateRange(nextSubmissionDate, nextExpirationDate);

    existing.dspUserId = nextDspUserId;
    existing.submissionDate = nextSubmissionDate;
    existing.description =
      dto.description !== undefined
        ? dto.description.trim()
        : existing.description;
    existing.supportingFileId = nextSupportingFileId;
    existing.expirationDate = nextExpirationDate;
    existing.updatedBy = userInfo.id ?? null;

    const saved = await this.userCertificationLicenseRepository.save(existing);
    return successResponse(
      saved,
      'Certification or license row updated successfully',
    );
  }

  async deleteCertificationLicense(id: string, userInfo: AuthTokenPayload) {
    const orgId = this.ensureOrgId(userInfo);
    const existing = await this.userCertificationLicenseRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
      select: ['id', 'orgId'],
    });

    if (!existing) {
      throw new NotFoundException('Certification or license row not found');
    }

    existing.deletedBy = userInfo.id ?? null;
    await this.userCertificationLicenseRepository.save(existing);
    await this.userCertificationLicenseRepository.softDelete(id);
    return successResponse({ id }, 'Certification or license row deleted');
  }

  /**
   * One list row per DSP. A name match returns every continuing-education
   * record for that DSP. A description match returns only the records that
   * match, so a search for a course name does not include that DSP's other
   * records.
   */
  private applyContinuingEducationScope(
    query: SelectQueryBuilder<UserContinuingEducation>,
    orgId: string,
    params: CommonPaginationOptionType,
  ) {
    query
      .leftJoin('item.dspUser', 'dspUser')
      .where('item.orgId = :orgId', { orgId })
      .andWhere('item.deletedAt IS NULL');

    if (params.dspId) {
      query.andWhere('item.dspUserId = :dspId', { dspId: params.dspId });
    }

    const search = params.search?.trim();
    if (search) {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('item.description ILIKE :search', {
            search: `%${search}%`,
          })
            .orWhere('dspUser.firstName ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere('dspUser.lastName ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere(
              "CONCAT(dspUser.firstName, ' ', dspUser.lastName) ILIKE :search",
              { search: `%${search}%` },
            );
        }),
      );
    }

    return query;
  }

  async listContinuingEducation(
    userInfo: AuthTokenPayload,
    params: CommonPaginationOptionType,
  ) {
    const orgId = this.ensureOrgId(userInfo);
    const page = Number(params.page) || 1;
    const limit = Number(params.limit) || 10;
    const skip = (page - 1) * limit;

    const filtered = this.applyContinuingEducationScope(
      this.userContinuingEducationRepository.createQueryBuilder('item'),
      orgId,
      params,
    );

    const countResult = await filtered
      .clone()
      .select('COUNT(DISTINCT item.dspUserId)', 'cnt')
      .getRawOne<{ cnt: string }>();
    const total = Number(countResult?.cnt ?? 0);

    const idsInnerQuery = filtered
      .clone()
      .select('item.dspUserId', 'dsp_user_id')
      .addSelect('MIN(dspUser.lastName)', 'last_name')
      .addSelect('MIN(dspUser.firstName)', 'first_name')
      .groupBy('item.dspUserId')
      .orderBy('last_name', 'ASC')
      .addOrderBy('first_name', 'ASC')
      .addOrderBy('item.dspUserId', 'ASC');

    const idRows = await this.userContinuingEducationRepository.manager
      .createQueryBuilder()
      .select('page.dsp_user_id', 'dsp_user_id')
      .addSelect('page.last_name', 'last_name')
      .addSelect('page.first_name', 'first_name')
      .from(`(${idsInnerQuery.getQuery()})`, 'page')
      .setParameters(idsInnerQuery.getParameters())
      .orderBy('page.last_name', 'ASC')
      .addOrderBy('page.first_name', 'ASC')
      .addOrderBy('page.dsp_user_id', 'ASC')
      .offset(skip)
      .limit(limit)
      .getRawMany<{ dsp_user_id: string }>();

    const dspIds = idRows
      .map((row) => row.dsp_user_id)
      .filter((id): id is string => Boolean(id));

    if (dspIds.length === 0) {
      return successResponse(
        {
          rows: [],
          total,
          page,
          limit,
          hasMore: false,
        },
        'Continuing education rows fetched successfully',
      );
    }

    const items = await this.applyContinuingEducationScope(
      this.userContinuingEducationRepository.createQueryBuilder('item'),
      orgId,
      params,
    )
      .andWhere('item.dspUserId IN (:...dspIds)', { dspIds })
      .orderBy('item.expirationDate', 'ASC')
      .addOrderBy('item.createdAt', 'DESC')
      .select([
        'item.id',
        'item.orgId',
        'item.dspUserId',
        'item.submissionDate',
        'item.description',
        'item.hours',
        'item.supportingFileId',
        'item.expirationDate',
        'item.createdAt',
        'item.updatedAt',
        'dspUser.id',
        'dspUser.firstName',
        'dspUser.lastName',
      ])
      .getMany();

    const recordsByDsp = new Map<string, UserContinuingEducation[]>();
    for (const item of items) {
      const existing = recordsByDsp.get(item.dspUserId) ?? [];
      existing.push(item);
      recordsByDsp.set(item.dspUserId, existing);
    }

    const rows = dspIds.map((dspUserId) => {
      const records = recordsByDsp.get(dspUserId) ?? [];
      const dspUser = records[0]?.dspUser;
      return {
        dspUserId,
        dspUser: dspUser
          ? {
              id: dspUser.id,
              firstName: dspUser.firstName,
              lastName: dspUser.lastName,
            }
          : null,
        recordCount: records.length,
        records,
      };
    });

    return successResponse(
      {
        rows,
        total,
        page,
        limit,
        hasMore: skip + rows.length < total,
      },
      'Continuing education rows fetched successfully',
    );
  }

  async createContinuingEducation(
    userInfo: AuthTokenPayload,
    dto: CreateUserContinuingEducationDto,
  ) {
    const orgId = this.ensureOrgId(userInfo);
    await this.ensureDspInOrg(orgId, dto.dspUserId);
    await this.ensureFileInOrg(orgId, dto.supportingFileId);
    this.ensureValidDateRange(dto.submissionDate, dto.expirationDate);

    const row = this.userContinuingEducationRepository.create({
      ...dto,
      orgId,
      description: dto.description.trim(),
      hours: String(dto.hours),
      supportingFileId: dto.supportingFileId ?? null,
      createdBy: userInfo.id ?? null,
      updatedBy: userInfo.id ?? null,
    });

    const saved = await this.userContinuingEducationRepository.save(row);
    return successResponse(
      saved,
      'Continuing education row created successfully',
    );
  }

  async updateContinuingEducation(
    id: string,
    userInfo: AuthTokenPayload,
    dto: UpdateUserContinuingEducationDto,
  ) {
    const orgId = this.ensureOrgId(userInfo);
    const existing = await this.userContinuingEducationRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException('Continuing education row not found');
    }

    const nextDspUserId = dto.dspUserId ?? existing.dspUserId;
    const nextSubmissionDate = dto.submissionDate ?? existing.submissionDate;
    const nextExpirationDate = dto.expirationDate ?? existing.expirationDate;
    const nextSupportingFileId =
      dto.supportingFileId === undefined
        ? existing.supportingFileId
        : dto.supportingFileId || null;
    const nextHours = dto.hours ?? Number(existing.hours);

    await this.ensureDspInOrg(orgId, nextDspUserId);
    await this.ensureFileInOrg(orgId, nextSupportingFileId);
    this.ensureValidDateRange(nextSubmissionDate, nextExpirationDate);

    existing.dspUserId = nextDspUserId;
    existing.submissionDate = nextSubmissionDate;
    existing.description =
      dto.description !== undefined
        ? dto.description.trim()
        : existing.description;
    existing.hours = String(nextHours);
    existing.supportingFileId = nextSupportingFileId;
    existing.expirationDate = nextExpirationDate;
    existing.updatedBy = userInfo.id ?? null;

    const saved = await this.userContinuingEducationRepository.save(existing);
    return successResponse(
      saved,
      'Continuing education row updated successfully',
    );
  }

  async deleteContinuingEducation(id: string, userInfo: AuthTokenPayload) {
    const orgId = this.ensureOrgId(userInfo);
    const existing = await this.userContinuingEducationRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
      select: ['id', 'orgId'],
    });
    if (!existing) {
      throw new NotFoundException('Continuing education row not found');
    }

    existing.deletedBy = userInfo.id ?? null;
    await this.userContinuingEducationRepository.save(existing);
    await this.userContinuingEducationRepository.softDelete(id);

    return successResponse({ id }, 'Continuing education row deleted');
  }

  findUserByEmail(email: string, options?: FindOneOptions<User>) {
    const normalizedEmail = normalizeEmail(email);
    return this.userRepository.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, {
          email: normalizedEmail,
        }),
      },
      relations: ['role'],
      ...options,
    });
  }

  findUserById(id: string, options?: FindOneOptions<User>) {
    return this.userRepository.findOne({
      where: { id },
      relations: ['role'],
      ...options,
    });
  }

  async checkIfUserExists(email: string) {
    const normalizedEmail = normalizeEmail(email);
    const user = await this.userRepository.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, {
          email: normalizedEmail,
        }),
        deletedAt: IsNull(),
      },
    });
    if (user) {
      return true;
    } else {
      return false;
    }
  }

  /**
   * Persists login / password-reset / OTP fields without profile completeness checks.
   * Used by AuthService so legacy DSP records missing gender or address can still recover access.
   */
  async patchForAuthFlow(id: string, data: Partial<IUser>): Promise<void> {
    const user = await this.userRepository.findOne({
      where: { id },
      select: ['id'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const { password, role, gender, dateOfBirth, clientIds, ...rest } = data;
    void role;
    void gender;
    void dateOfBirth;
    void clientIds;

    const payload: Partial<User> = { ...rest };
    if (password) {
      payload.password = await bcrypt.hash(password, 10);
    }

    await this.userRepository.update(id, payload);
  }

  async update(id: string, data: Partial<IUser>, actorUser?: AuthTokenPayload) {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['role'],
    });

    if (!user) {
      await this.activityLogger.failure(ACTIVITY_LOGS.UPDATE_USER, {
        actorUserId: actorUser?.id,
        orgId: actorUser?.org_id,
        resource: 'User',
        description: `Failed to update user ${id}: User not found`,
      });
      throw new NotFoundException('User not found');
    }

    // Org-scoped access control: actor can only edit users in their own organisation
    if (actorUser?.org_id) {
      const targetUserOrg = await this.userOrgRepository.findOne({
        where: { userId: id, orgId: actorUser.org_id },
      });
      if (!targetUserOrg) {
        throw new ForbiddenException(
          'You can only edit users in your organization',
        );
      }
    }

    const {
      role,
      password,
      clientIds: rowCIds,
      passwordChangeOnLogin,
      clockOutReminderDistanceValue,
      clockOutReminderDistanceUnit,
      clockOutReminderHours,
      clearClockOutReminderOverride,
      gender,
      dateOfBirth,
      ...rest
    } = data;

    if (data.allowOneToTwoCare !== undefined) {
      if (
        !actorUser ||
        ![Roles.ADMIN, Roles.SUPERADMIN].includes(actorUser.role as Roles)
      ) {
        throw new ForbiddenException(
          'Only an admin can change Allow 1 to 2 Care',
        );
      }
      if (data.allowOneToTwoCare && (role ?? user.role?.slug) !== 'DSP') {
        throw new BadRequestException('1 to 2 care is only available for DSPs');
      }
    }
    if (role !== undefined && role !== 'DSP') rest.allowOneToTwoCare = false;

    const isRoleChange =
      role !== undefined && role !== (user.role?.slug as string | undefined);

    this.assertActorCanChangeUserRole(
      actorUser,
      user.role?.slug,
      isRoleChange ? role : undefined,
    );

    // Role hierarchy check for SuperAdmin users (non-role profile edits):
    // 1. Seeded SuperAdmin can edit ANY SuperAdmin
    // 2. Invited SuperAdmin can only edit SuperAdmins they personally invited
    // 3. Any SuperAdmin can change roles for any user (handled above)
    // 4. System operations (like setPassword) don't have actorUser, so skip this check
    if (
      actorUser &&
      (user.role?.slug as Roles) === Roles.SUPERADMIN &&
      !isRoleChange
    ) {
      const isSeededSuperAdmin =
        normalizeEmail(actorUser.email ?? '') ===
        normalizeEmail(getSeededSuperAdminEmail());
      const isInvitedByActor = user.createdBy === actorUser.id;

      if (!isSeededSuperAdmin && !isInvitedByActor) {
        throw new ForbiddenException(
          'You can only edit SuperAdmin users that you invited',
        );
      }
    }

    if (
      normalizeEmail(user.email) === normalizeEmail(getSeededSuperAdminEmail())
    ) {
      if (isRoleChange && (role as Roles) !== Roles.SUPERADMIN) {
        throw new ForbiddenException(
          'The primary Super Admin account role cannot be changed',
        );
      }
      if (data.status !== undefined && data.status !== UserStatus.ACTIVE) {
        throw new ForbiddenException(
          'The primary Super Admin account cannot be deactivated',
        );
      }
    }

    const adminSetsPasswordForInvitedUser = Boolean(
      actorUser && user.status === UserStatus.INVITED && password,
    );

    // Invited users: block manual status dropdown changes until onboarding completes.
    // Exception: admin may activate by setting a password (handled below).
    // Unaffected: invite setPassword flow (no actorUser) still passes status ACTIVE directly.
    if (
      user.status === UserStatus.INVITED &&
      actorUser &&
      data.status !== undefined &&
      data.status !== UserStatus.INVITED &&
      !adminSetsPasswordForInvitedUser
    ) {
      throw new ForbiddenException(
        'Cannot change the status of an invited user who has not yet set their password',
      );
    }

    let roleData;
    if (role) {
      roleData = await this.roleRepository.findOne({
        where: { slug: role },
      });
    }

    if (actorUser?.org_id) {
      const phoneToCheck = rest.phone !== undefined ? rest.phone : user.phone;
      if (phoneToCheck) {
        await this.assertUserPhoneAvailable(actorUser.org_id, phoneToCheck, id);
      }
    }

    if (rest.profileImageFileId !== undefined && actorUser?.org_id) {
      await this.assertValidUserProfileImage(
        id,
        actorUser.org_id,
        rest.profileImageFileId,
      );
    }

    let locationPatch: Partial<
      Pick<User, 'state' | 'county' | 'stateCounties'>
    > = {};
    if (
      rest.state !== undefined ||
      rest.county !== undefined ||
      rest.stateCounties !== undefined
    ) {
      const location = resolveUserLocationFields({
        state: rest.state !== undefined ? rest.state : user.state,
        county: rest.county !== undefined ? rest.county : user.county,
        stateCounties:
          rest.stateCounties !== undefined
            ? rest.stateCounties
            : user.stateCounties,
      });
      locationPatch = {
        state: location.state,
        county: location.county,
        stateCounties: location.stateCounties,
      };
      delete rest.state;
      delete rest.county;
      delete rest.stateCounties;
    }

    const effectiveRoleSlug = role ?? user.role?.slug ?? '';
    const validateProfileCompleteness = shouldValidateUserProfileCompleteness(
      data as Record<string, unknown>,
    );
    if (validateProfileCompleteness) {
      this.assertUserAddressRequired(effectiveRoleSlug, {
        address:
          rest.address !== undefined ? rest.address : (user.address ?? null),
        city: rest.city !== undefined ? rest.city : (user.city ?? null),
        zipCode:
          rest.zipCode !== undefined ? rest.zipCode : (user.zipCode ?? null),
        state:
          locationPatch.state !== undefined
            ? locationPatch.state
            : (user.state ?? null),
        county:
          locationPatch.county !== undefined
            ? locationPatch.county
            : (user.county ?? null),
        stateCounties:
          locationPatch.stateCounties !== undefined
            ? locationPatch.stateCounties
            : (user.stateCounties ?? null),
      });
    }

    const payLoad: Partial<User> = {
      ...rest,
      ...locationPatch,
      ...(password && { password: await bcrypt.hash(password, 10) }),
      roleId: roleData?.id,
      updatedBy: actorUser?.id || null,
      ...dspProfileFieldsToClearOnRoleChange(
        user.role?.slug,
        effectiveRoleSlug,
      ),
    };

    if (gender !== undefined || dateOfBirth !== undefined) {
      Object.assign(
        payLoad,
        resolveDspProfileFieldsForWrite(effectiveRoleSlug, {
          gender: gender !== undefined ? gender : user.gender,
          dateOfBirth:
            dateOfBirth !== undefined ? dateOfBirth : user.dateOfBirth,
        }),
      );
    }

    if (validateProfileCompleteness) {
      assertDspDemographicsRequired(effectiveRoleSlug, {
        gender:
          payLoad.gender !== undefined ? payLoad.gender : (user.gender ?? null),
        dateOfBirth:
          payLoad.dateOfBirth !== undefined
            ? payLoad.dateOfBirth
            : (user.dateOfBirth ?? null),
      });
    }

    // Admin-set password: user logs in with that password (no forced change).
    // Checkbox only (no new password): require user to change password on next login.
    if (actorUser && password) {
      payLoad.mustChangePassword = false;
    } else if (passwordChangeOnLogin !== undefined) {
      payLoad.mustChangePassword = passwordChangeOnLogin;
    } else if (password) {
      payLoad.mustChangePassword = false;
    }

    // Admin-set password completes invite onboarding without breaking the self-serve
    // setPassword flow (that path has no actorUser and supplies status ACTIVE itself).
    if (adminSetsPasswordForInvitedUser) {
      payLoad.status = UserStatus.ACTIVE;
      payLoad.resetPassToken = null;
      payLoad.activatedAt = new Date();
    }

    if (actorUser) {
      await this.activityLogger.success(ACTIVITY_LOGS.UPDATE_USER, {
        actorUserId: actorUser?.id,
        targetUserId: user.id,
        orgId: actorUser?.org_id,
        roleId: actorUser?.role_id,
        resource: 'User',
        description: `User ${user.email} updated successfully`,
      });

      if (password) {
        try {
          const name = `${user.firstName} ${user.lastName}`;
          await this.mailService.sendPasswordChangeMail(
            user.email,
            name,
            password,
          );
        } catch (error) {
          await this.activityLogger.failure(
            ACTIVITY_LOGS.ADMIN_RESET_PASSWORD,
            {
              actorUserId: actorUser?.id,
              orgId: actorUser?.org_id,
              resource: 'Admin',
              description: `Failed to send Admin Reset Password email to ${user.email}: ${error.message}`,
            },
          );
          throw error;
        }
      }
    }

    await this.userRepository.update(id, payLoad);

    const hasClockOutReminderUpdate =
      clearClockOutReminderOverride === true ||
      clockOutReminderDistanceValue !== undefined ||
      clockOutReminderDistanceUnit !== undefined ||
      clockOutReminderHours !== undefined;

    if (hasClockOutReminderUpdate && actorUser?.org_id) {
      const orgUserPatch: Partial<OrgUser> = {};

      if (clearClockOutReminderOverride === true) {
        orgUserPatch.clockOutReminderDistanceValue = null;
        orgUserPatch.clockOutReminderDistanceUnit = null;
        orgUserPatch.clockOutReminderHours = null;
      } else {
        if (clockOutReminderDistanceValue !== undefined) {
          orgUserPatch.clockOutReminderDistanceValue =
            clockOutReminderDistanceValue;
        }
        if (clockOutReminderDistanceUnit !== undefined) {
          orgUserPatch.clockOutReminderDistanceUnit =
            clockOutReminderDistanceUnit;
        }
        if (clockOutReminderHours !== undefined) {
          orgUserPatch.clockOutReminderHours = clockOutReminderHours;
        }
      }

      orgUserPatch.updatedBy = actorUser.id ?? null;
      await this.userOrgRepository.update(
        { userId: id, orgId: actorUser.org_id },
        orgUserPatch,
      );
    }

    const updatedUser = await this.userRepository.findOne({
      where: { id },
      relations: ['role'],
    });

    const updatedUserOrgRow = await this.userOrgRepository.findOne({
      where: { userId: id, orgId: actorUser?.org_id },
    });
    const orgIdForEvent = updatedUserOrgRow?.orgId ?? actorUser?.org_id;
    const statusChanged =
      payLoad.status !== undefined && payLoad.status !== user.status;

    // Only process client assignments if clientIds is explicitly provided
    if (rowCIds !== undefined) {
      const clientIds = Array.isArray(rowCIds) ? rowCIds : [rowCIds];
      const assignmentRoleSlug = role ?? user.role?.slug ?? '';
      this.assertClientIdsForRole(assignmentRoleSlug, clientIds);

      const usesResponsiblePartyLinks =
        assignmentRoleSlug === String(Roles.RESPONSIBLE_PARTY);

      const assignedPatientsIds = usesResponsiblePartyLinks
        ? (
            await this.responsiblePartyPatientRepository.find({
              select: ['clientId'],
              where: { userId: user.id },
            })
          ).map((link) => link.clientId)
        : (
            await this.caregiverPatientRepository.find({
              select: ['clientId'],
              where: { userId: user.id },
            })
          ).map((link) => link.clientId);

      const newClientIds =
        clientIds?.filter((id) => !assignedPatientsIds.includes(id)) || [];
      const deletedClientIds =
        assignedPatientsIds.filter((id) => !clientIds?.includes(id)) || [];

      if (newClientIds.length > 0) {
        await this.saveClientAssignmentsForRole(
          user.id,
          assignmentRoleSlug,
          newClientIds,
        );
      }

      if (deletedClientIds.length > 0) {
        if (usesResponsiblePartyLinks) {
          await softRemoveResponsiblePartyLinksForPairs(
            this.responsiblePartyPatientRepository,
            user.id,
            deletedClientIds,
            actorUser?.id ?? null,
          );
        } else {
          await softRemoveCaregiverLinksForPairs(
            this.caregiverPatientRepository,
            user.id,
            deletedClientIds,
            actorUser?.id ?? null,
          );
        }
      }
    }

    await this.ensureDspUnityAdminAssignment(
      role ?? user.role?.slug,
      user.id,
      actorUser?.org_id,
    );

    if (orgIdForEvent) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(orgIdForEvent, 'USER', TriggerType.UPDATE, {
          ...user,
          ...payLoad,
        }),
      );
      if (statusChanged) {
        this.eventEmitter.emit(
          'entity.lifecycle',
          new EntityLifecycleEvent(
            orgIdForEvent,
            'USER',
            TriggerType.STATUS_CHANGE,
            { ...user, ...payLoad },
          ),
        );
      }
    }

    return successResponse(updatedUser ?? user, 'User updated successfully');
  }

  // update(id: string, updateUserDto: UpdateUserDto) {
  //   return this.userRepository.update(id);
  // }

  async remove(id: string, actorUser?: AuthTokenPayload) {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['role'],
    });

    if (!user) {
      await this.activityLogger.failure(ACTIVITY_LOGS.DELETE_USER, {
        actorUserId: actorUser?.id,
        orgId: actorUser?.org_id,
        resource: 'User',
        description: `Failed to delete user ${id}: User not found`,
      });
      throw new NotFoundException('User not found');
    }

    // Role hierarchy check for SuperAdmin users:
    // 1. Seeded SuperAdmin can delete ANY SuperAdmin
    // 2. Invited SuperAdmin can only delete SuperAdmins they personally invited
    if (
      normalizeEmail(user.email) === normalizeEmail(getSeededSuperAdminEmail())
    ) {
      throw new ForbiddenException(
        'The primary Super Admin account cannot be deleted',
      );
    }

    if (actorUser && (user.role?.slug as Roles) === Roles.SUPERADMIN) {
      const isSeededSuperAdmin =
        normalizeEmail(actorUser.email ?? '') ===
        normalizeEmail(getSeededSuperAdminEmail());
      const isInvitedByActor = user.createdBy === actorUser.id;

      if (!isSeededSuperAdmin && !isInvitedByActor) {
        throw new ForbiddenException(
          'You can only delete SuperAdmin users that you invited',
        );
      }
    }

    await this.activityLogger.success(ACTIVITY_LOGS.DELETE_USER, {
      actorUserId: actorUser?.id,
      targetUserId: user.id,
      orgId: actorUser?.org_id,
      roleId: actorUser?.role_id,
      resource: 'User',
      description: `User ${user.email} deleted successfully`,
    });
    await softRemoveCaregiverLinksForUser(
      this.caregiverPatientRepository,
      id,
      actorUser?.id ?? null,
    );
    await softRemoveResponsiblePartyLinksForUser(
      this.responsiblePartyPatientRepository,
      id,
      actorUser?.id ?? null,
    );
    await this.userRepository.update(id, { deletedBy: actorUser?.id });
    await this.userRepository.softDelete(id);

    if (actorUser?.org_id) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(
          actorUser.org_id,
          'USER',
          TriggerType.DELETION,
          user as unknown as Record<string, unknown>,
        ),
      );
    }
  }

  async findUsersForChat(
    currentUserId: string, // 👈 pass logged-in user id
    params: CommonPaginationOptionType & {
      status?: string;
      userId?: string;
      orgId?: string;
    },
  ) {
    const page = Number(params.page) || 1;
    const limit = Number(params.limit) || 10;
    const skip = (page - 1) * limit;

    const query = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoinAndSelect('user.userOrgs', 'userOrg')
      .where('user.deletedAt IS NULL');

    /**
     * -------------------------
     * ORGANIZATION FILTER
     * -------------------------
     */
    query.andWhere('user.id != :currentUserId', {
      currentUserId,
    });

    if (params.orgId) {
      query.andWhere('userOrg.orgId = :orgId', { orgId: params.orgId });
    }

    // Only roles that are allowed in organization chat (SuperAdmin, Admin, DSP).
    query.andWhere('role.slug IN (:...chatRoles)', {
      chatRoles: [...CHAT_PARTICIPANT_ROLE_SLUGS],
    });

    // New Chat picker: only users who have completed onboarding (not INVITED / INACTIVE).
    query.andWhere('user.status = :chatUserStatus', {
      chatUserStatus: UserStatus.ACTIVE,
    });

    /**
     * -------------------------
     * SEARCH
     * -------------------------
     */
    const chatSearchTerm = params.search?.trim();
    if (chatSearchTerm) {
      const chatSearchPattern = `%${chatSearchTerm}%`;
      query.andWhere(
        new Brackets((qb) => {
          this.applyUserListSearchConditions(
            qb,
            chatSearchTerm,
            chatSearchPattern,
          );
        }),
      );
    }

    try {
      const total = await query.clone().getCount();

      const rows = await query
        .select([
          'user.id',
          'user.firstName',
          'user.lastName',
          'user.email',
          'user.createdAt',
          'role.id',
          'role.name',
          'role.slug',
        ])
        .orderBy('user.createdAt', 'DESC')
        .skip(skip)
        .take(limit)
        .getMany();

      return {
        rows,
        total,
        page,
        limit,
        hasMore: skip + rows.length < total,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException('Database error');
    }
  }

  /** Admin (or inviting user) stored on `users.created_by` for this DSP. */
  async getDspInvitingAdmin(dspUserId: string) {
    const recipients = await this.getDspChatRecipients(dspUserId, null);
    const inviting = recipients.find((r) => r.isInvitingAdmin);
    if (!inviting) {
      throw new NotFoundException(
        'No inviting administrator is associated with this account',
      );
    }
    const { isInvitingAdmin: _omit, ...contact } = inviting;
    return contact;
  }

  /**
   * DSP messaging recipients: org Super Admins plus the admin who created this DSP.
   * Super Admins are resolved within the DSP's organization when orgId is provided.
   */
  async getDspChatRecipients(dspUserId: string, orgId: string | null) {
    const dsp = await this.userRepository.findOne({
      where: { id: dspUserId },
      select: ['id', 'createdBy'],
    });
    if (!dsp) {
      throw new NotFoundException('User not found');
    }

    type RecipientRow = {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
      role: { name: string; slug: string } | null;
      isInvitingAdmin?: boolean;
    };

    const byId = new Map<string, RecipientRow>();

    const addUser = (user: User, isInvitingAdmin = false) => {
      if (byId.has(user.id)) {
        if (isInvitingAdmin) {
          byId.get(user.id)!.isInvitingAdmin = true;
        }
        return;
      }
      byId.set(user.id, {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role ? { name: user.role.name, slug: user.role.slug } : null,
        ...(isInvitingAdmin ? { isInvitingAdmin: true } : {}),
      });
    };

    if (orgId) {
      const superAdmins = await this.userRepository
        .createQueryBuilder('user')
        .leftJoinAndSelect('user.role', 'role')
        .innerJoin('user.userOrgs', 'userOrg')
        .where('userOrg.orgId = :orgId', { orgId })
        .andWhere('role.slug = :superadminSlug', {
          superadminSlug: Roles.SUPERADMIN,
        })
        .andWhere('user.deletedAt IS NULL')
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .getMany();
      superAdmins.forEach((u) => addUser(u));
    }

    if (dsp.createdBy) {
      const admin = await this.userRepository.findOne({
        where: { id: dsp.createdBy, deletedAt: IsNull() },
        relations: ['role'],
      });
      if (admin) {
        addUser(admin, true);
      }
    }

    const recipients = [...byId.values()];
    if (recipients.length === 0) {
      throw new NotFoundException(
        'No chat administrators are available for this account',
      );
    }

    return recipients;
  }

  private async assertValidUserProfileImage(
    userId: string,
    orgId: string,
    fileId: string | null | undefined,
  ): Promise<void> {
    if (fileId === undefined || fileId === null) return;

    const record = await this.filesService.findOneForOrg(fileId, orgId);
    if (
      record.relatedEntityType !== FileRelatedEntityType.USER ||
      record.relatedEntityId !== userId
    ) {
      throw new BadRequestException(
        'Profile image must be a file attached to this user',
      );
    }

    if (!record.mimeType?.startsWith('image/')) {
      throw new BadRequestException('Profile image must be an image file');
    }
  }

  async findProfileImageFileForDownload(
    userId: string,
    actor: AuthTokenPayload,
  ): Promise<FileRecord> {
    const orgId = actor.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    if (actor.id !== userId) {
      throw new ForbiddenException(
        'You can only access your own profile image',
      );
    }

    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: ['id', 'profileImageFileId'],
    });
    if (!user?.profileImageFileId) {
      throw new NotFoundException('Profile image not found');
    }

    const record = await this.filesService.findOneForOrg(
      user.profileImageFileId,
      orgId,
    );
    if (
      record.relatedEntityType !== FileRelatedEntityType.USER ||
      record.relatedEntityId !== userId
    ) {
      throw new NotFoundException('Profile image not found');
    }
    if (!record.mimeType?.startsWith('image/')) {
      throw new NotFoundException('Profile image not found');
    }

    return record;
  }

  async uploadMyProfileImage(
    actor: AuthTokenPayload,
    file: Express.Multer.File,
  ) {
    const orgId = actor.org_id;
    const userId = actor.id;
    if (!orgId || !userId) {
      throw new UnauthorizedException('Invalid session');
    }
    if (!file) {
      throw new BadRequestException('Profile image file is required');
    }

    await this.filesService.assertRelatedEntityInOrg(
      orgId,
      FileRelatedEntityType.USER,
      userId,
    );

    const { saved } = await this.filesService.saveUploadedFilesFromMulter({
      orgId,
      uploadedByUserId: userId,
      relatedEntityType: FileRelatedEntityType.USER,
      relatedEntityId: userId,
      files: [file],
      profile: 'documentsAndImages',
      documentType: 'Profile Image',
    });

    const uploaded = saved[0];
    if (!uploaded?.id) {
      throw new BadRequestException('Failed to save profile image');
    }

    await this.userRepository.update(userId, {
      profileImageFileId: uploaded.id,
      updatedBy: userId,
    });

    return successResponse(
      { profileImageFileId: uploaded.id },
      'Profile image uploaded successfully',
    );
  }

  async removeMyProfileImage(actor: AuthTokenPayload) {
    const userId = actor.id;
    if (!userId) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.userRepository.update(userId, {
      profileImageFileId: null,
      updatedBy: userId,
    });

    return successResponse(null, 'Profile image removed successfully');
  }
}
