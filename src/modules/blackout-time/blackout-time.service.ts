import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { EntityManager, In, IsNull, Repository } from 'typeorm';
import { RbacModule, Roles, UserStatus } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  ActionItem,
  ActionItemPriority,
  ActionItemStatus,
  ActionItemType,
  AlertType,
} from '@modules/action-item/entities/action-item.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { EmailAlertService } from '@modules/notification/email-alert/email-alert.service';
import { HardCodedEmailAlertKey } from '@modules/notification/email-alert/hard-coded-email-alert.registry';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import {
  actionCenterNotificationChannel,
  withActionCenterDeepLink,
} from '@modules/action-item/utils/action-center-notification-deep-link.util';
import { withBlackoutExceptionDeepLink } from './utils/blackout-exception-notification-deep-link.util';
import { User } from '@modules/user/entities/user.entity';
import { MailService } from '@shared/mail/mail.service';
import {
  findAllActiveBlackoutsForPatient,
  toDate,
} from './blackout-time.match';
import {
  CheckBlackoutDto,
  CreateBlackoutExceptionDto,
  CreateBlackoutTimeDto,
  DenyBlackoutExceptionDto,
  UpdateBlackoutTimeDto,
} from './dto/blackout-time.dto';
import { BlackoutExceptionRequest } from './entities/blackout-exception-request.entity';
import { BlackoutExceptionStatus } from './entities/blackout-exception-status.enum';
import { BlackoutTime } from './entities/blackout-time.entity';

const RESOLVE_TOKEN_TTL_DAYS = 7;

@Injectable()
export class BlackoutTimeService {
  private readonly logger = new Logger(BlackoutTimeService.name);

  constructor(
    @InjectRepository(BlackoutTime)
    private readonly blackoutRepository: Repository<BlackoutTime>,
    @InjectRepository(BlackoutExceptionRequest)
    private readonly exceptionRepository: Repository<BlackoutExceptionRequest>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(ActionItem)
    private readonly actionItemRepository: Repository<ActionItem>,
    private readonly emailAlertService: EmailAlertService,
    private readonly notificationService: NotificationService,
    private readonly mailService: MailService,
  ) {}

  private normalizeTime(value: string): string {
    const parts = value.split(':');
    const hh = parts[0]?.padStart(2, '0') ?? '00';
    const mm = parts[1]?.padStart(2, '0') ?? '00';
    const ss = parts[2]?.padStart(2, '0') ?? '00';
    return `${hh}:${mm}:${ss}`;
  }

  private validateWindow(dto: {
    startDate: string;
    endDate: string;
    daysOfWeek: number[];
    startTime: string;
    endTime: string;
    applyToAllClients: boolean;
    clientIds?: string[];
  }) {
    if (dto.startDate > dto.endDate) {
      throw new BadRequestException('startDate must be on or before endDate');
    }
    if (!dto.daysOfWeek?.length) {
      throw new BadRequestException('Select at least one day of week');
    }
    if (!dto.applyToAllClients && !(dto.clientIds?.length ?? 0)) {
      // Specific-client mode requires at least one client unless geo filters alone
      // (validated in create/update with full dto)
    }
  }

  private assertOrg(user: AuthTokenPayload): string {
    if (!user.org_id) {
      throw new BadRequestException('Organization not found');
    }
    return user.org_id;
  }

  async create(dto: CreateBlackoutTimeDto, user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    this.validateWindow({
      ...dto,
      daysOfWeek: dto.daysOfWeek,
    });

    if (
      !dto.applyToAllClients &&
      !(dto.clientIds?.length ?? 0) &&
      !(dto.counties?.length ?? 0) &&
      !(dto.cities?.length ?? 0) &&
      !(dto.schools?.length ?? 0)
    ) {
      throw new BadRequestException(
        'Select all clients, specific clients, or at least one county/city/school filter',
      );
    }

    const saved = await this.blackoutRepository.save(
      this.blackoutRepository.create({
        orgId,
        reason: dto.reason.trim(),
        startDate: dto.startDate.slice(0, 10),
        endDate: dto.endDate.slice(0, 10),
        daysOfWeek: dto.daysOfWeek,
        startTime: this.normalizeTime(dto.startTime),
        endTime: this.normalizeTime(dto.endTime),
        applyToAllClients: dto.applyToAllClients,
        clientIds: dto.applyToAllClients ? [] : (dto.clientIds ?? []),
        counties: dto.counties ?? [],
        cities: dto.cities ?? [],
        schools: dto.schools ?? [],
        isActive: dto.isActive ?? true,
        createdBy: user.id ?? null,
        updatedBy: user.id ?? null,
      }),
    );

    return successResponse(saved, 'Blackout time created');
  }

  async findAll(user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    const rows = await this.blackoutRepository.find({
      where: { orgId },
      order: { startDate: 'DESC', createdAt: 'DESC' },
    });
    return successResponse(rows, 'Blackout times fetched');
  }

  async findOne(id: string, user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    const row = await this.blackoutRepository.findOne({ where: { id, orgId } });
    if (!row) throw new NotFoundException('Blackout time not found');
    return successResponse(row, 'Blackout time fetched');
  }

  async update(id: string, dto: UpdateBlackoutTimeDto, user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    const row = await this.blackoutRepository.findOne({ where: { id, orgId } });
    if (!row) throw new NotFoundException('Blackout time not found');

    if (dto.reason !== undefined) row.reason = dto.reason.trim();
    if (dto.startDate !== undefined) row.startDate = dto.startDate.slice(0, 10);
    if (dto.endDate !== undefined) row.endDate = dto.endDate.slice(0, 10);
    if (dto.daysOfWeek !== undefined) row.daysOfWeek = dto.daysOfWeek;
    if (dto.startTime !== undefined) {
      row.startTime = this.normalizeTime(dto.startTime);
    }
    if (dto.endTime !== undefined) {
      row.endTime = this.normalizeTime(dto.endTime);
    }
    if (dto.applyToAllClients !== undefined) {
      row.applyToAllClients = dto.applyToAllClients;
      if (dto.applyToAllClients) row.clientIds = [];
    }
    if (dto.clientIds !== undefined && !row.applyToAllClients) {
      row.clientIds = dto.clientIds;
    }
    if (dto.counties !== undefined) row.counties = dto.counties;
    if (dto.cities !== undefined) row.cities = dto.cities;
    if (dto.schools !== undefined) row.schools = dto.schools;
    if (dto.isActive !== undefined) row.isActive = dto.isActive;
    row.updatedBy = user.id ?? null;

    this.validateWindow({
      startDate: row.startDate,
      endDate: row.endDate,
      daysOfWeek: row.daysOfWeek,
      startTime: String(row.startTime),
      endTime: String(row.endTime),
      applyToAllClients: row.applyToAllClients,
      clientIds: row.clientIds,
    });

    const saved = await this.blackoutRepository.save(row);
    return successResponse(saved, 'Blackout time updated');
  }

  async remove(id: string, user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    const row = await this.blackoutRepository.findOne({ where: { id, orgId } });
    if (!row) throw new NotFoundException('Blackout time not found');
    await this.blackoutRepository.softRemove(row);
    return successResponse({ id }, 'Blackout time deleted');
  }

  async checkForClient(dto: CheckBlackoutDto, user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    const at = dto.at ? new Date(dto.at) : new Date();
    const matches = await this.findMatchingBlackouts(orgId, dto.clientId, at);
    if (!matches.length) {
      return successResponse({ inBlackout: false }, 'No active blackout');
    }

    const primary = matches[0];
    const approved = await this.findUsableApprovedExceptionAmong(
      orgId,
      matches.map((m) => m.id),
      dto.clientId,
      user.id!,
    );

    return successResponse(
      {
        inBlackout: true,
        blackoutId: primary.id,
        reason: primary.reason,
        matchingBlackoutIds: matches.map((m) => m.id),
        hasApprovedException: Boolean(approved),
        approvedExceptionId: approved?.id ?? null,
        message: `You are in a blackout for "${primary.reason}". Please explain the Clock-In.`,
      },
      'Active blackout found',
    );
  }

  async findMatchingBlackout(
    orgId: string,
    clientId: string,
    rawAt: Date = new Date(),
  ): Promise<BlackoutTime | null> {
    const matches = await this.findMatchingBlackouts(orgId, clientId, rawAt);
    return matches[0] ?? null;
  }

  /**
   * All currently matching blackouts for this client, oldest-first so
   * overlapping rules resolve to a stable primary rule.
   */
  async findMatchingBlackouts(
    orgId: string,
    clientId: string,
    rawAt: Date = new Date(),
  ): Promise<BlackoutTime[]> {
    const at = toDate(rawAt);
    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
      select: ['id', 'county', 'school', 'address'],
    });
    if (!patient) return [];

    const blackouts = await this.blackoutRepository.find({
      where: { orgId, isActive: true },
    });

    return findAllActiveBlackoutsForPatient(
      blackouts,
      {
        id: patient.id,
        county: patient.county,
        school: patient.school,
        address: patient.address,
      },
      at,
    );
  }

  async findUsableApprovedException(
    orgId: string,
    blackoutId: string,
    clientId: string,
    dspId: string,
  ): Promise<BlackoutExceptionRequest | null> {
    return this.findUsableApprovedExceptionAmong(
      orgId,
      [blackoutId],
      clientId,
      dspId,
    );
  }

  /**
   * One approved exception covers any overlapping blackout that is active at
   * clock-in time for the same DSP + client.
   */
  async findUsableApprovedExceptionAmong(
    orgId: string,
    blackoutIds: string[],
    clientId: string,
    dspId: string,
  ): Promise<BlackoutExceptionRequest | null> {
    const ids = [...new Set(blackoutIds.filter(Boolean))];
    if (!ids.length) return null;

    return this.exceptionRepository.findOne({
      where: {
        orgId,
        blackoutId: In(ids),
        clientId,
        dspId,
        status: BlackoutExceptionStatus.APPROVED,
        consumedAt: IsNull(),
      },
      order: { resolvedAt: 'DESC' },
    });
  }

  async assertClockInAllowed(params: {
    orgId: string;
    clientId: string;
    dspId: string;
    exceptionRequestId?: string | null;
    at?: Date;
  }): Promise<BlackoutExceptionRequest | null> {
    const at = toDate(params.at ?? new Date());
    const matches = await this.findMatchingBlackouts(
      params.orgId,
      params.clientId,
      at,
    );
    if (!matches.length) return null;

    const primary = matches[0];
    const matchIds = matches.map((m) => m.id);

    let exception: BlackoutExceptionRequest | null = null;
    const exceptionRequestId = params.exceptionRequestId?.trim() || null;
    if (exceptionRequestId) {
      exception = await this.exceptionRepository.findOne({
        where: {
          id: exceptionRequestId,
          orgId: params.orgId,
          blackoutId: In(matchIds),
          clientId: params.clientId,
          dspId: params.dspId,
          status: BlackoutExceptionStatus.APPROVED,
          consumedAt: IsNull(),
        },
      });
    }

    // Approval for any currently matching blackout unlocks this clock-in once.
    if (!exception) {
      exception = await this.findUsableApprovedExceptionAmong(
        params.orgId,
        matchIds,
        params.clientId,
        params.dspId,
      );
    }

    if (!exception) {
      // 400 (not 403): this is a business-rule gate, not an auth/RBAC denial.
      throw new BadRequestException({
        code: 'BLACKOUT_ACTIVE',
        message: `You are in a blackout for "${primary.reason}". Please explain the Clock-In.`,
        blackoutId: primary.id,
        reason: primary.reason,
      });
    }

    return exception;
  }

  /**
   * Pass the caller's transactional manager so the approval is only burned if
   * the visit it belongs to is actually committed. The update is conditional on
   * `consumedAt IS NULL` so two concurrent clock-ins cannot reuse one approval.
   */
  async consumeException(
    exception: BlackoutExceptionRequest,
    visitId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const consumedAt = new Date();
    const repo = manager
      ? manager.getRepository(BlackoutExceptionRequest)
      : this.exceptionRepository;

    const result = await repo
      .createQueryBuilder()
      .update(BlackoutExceptionRequest)
      .set({ consumedAt, visitId })
      .where('id = :id', { id: exception.id })
      .andWhere('status = :status', {
        status: BlackoutExceptionStatus.APPROVED,
      })
      .andWhere('consumed_at IS NULL')
      .execute();

    if (!result.affected) {
      const existing = await repo.findOne({ where: { id: exception.id } });
      // Idempotent retry for the same visit (e.g. offline sync replay).
      if (existing?.visitId === visitId && existing.consumedAt) {
        exception.consumedAt = existing.consumedAt;
        exception.visitId = existing.visitId;
        return;
      }
      throw new BadRequestException({
        code: 'BLACKOUT_ACTIVE',
        message:
          'This blackout exception was already used. Please request a new exception.',
        blackoutId: exception.blackoutId,
      });
    }

    exception.consumedAt = consumedAt;
    exception.visitId = visitId;
  }

  async requestException(
    dto: CreateBlackoutExceptionDto,
    user: AuthTokenPayload,
    origin?: string,
  ) {
    const orgId = this.assertOrg(user);
    const dspId = user.id!;
    const blackout = await this.blackoutRepository.findOne({
      where: { id: dto.blackoutId, orgId, isActive: true },
    });
    if (!blackout) throw new NotFoundException('Blackout time not found');

    const patient = await this.patientRepository.findOne({
      where: { id: dto.clientId, orgId },
      select: ['id', 'firstName', 'lastName'],
    });
    if (!patient) throw new NotFoundException('Client not found');

    const pending = await this.exceptionRepository.findOne({
      where: {
        orgId,
        blackoutId: blackout.id,
        clientId: dto.clientId,
        dspId,
        status: BlackoutExceptionStatus.PENDING,
      },
    });
    if (pending) {
      throw new BadRequestException(
        'You already have a pending blackout exception for this client.',
      );
    }

    const resolveToken = randomUUID().replace(/-/g, '');
    const expires = new Date();
    expires.setDate(expires.getDate() + RESOLVE_TOKEN_TTL_DAYS);

    const saved = await this.exceptionRepository.save(
      this.exceptionRepository.create({
        orgId,
        blackoutId: blackout.id,
        clientId: dto.clientId,
        dspId,
        explanation: dto.explanation.trim(),
        status: BlackoutExceptionStatus.PENDING,
        resolveToken,
        tokenExpiresAt: expires,
      }),
    );

    const dsp = await this.userRepository.findOne({
      where: { id: dspId },
      select: ['id', 'firstName', 'lastName', 'email'],
    });
    const dspName = this.formatPersonName(dsp?.firstName, dsp?.lastName, 'DSP');
    const clientName = this.formatPersonName(
      patient.firstName,
      patient.lastName,
      'Client',
    );

    await this.createUrgentAdminAlert({
      orgId,
      title: 'Blackout Clock-In Exception Request',
      details: `${dspName} requested clock-in during blackout "${blackout.reason}" for ${clientName}. Explanation: ${saved.explanation}`,
      dspId,
      clientId: dto.clientId,
      context: {
        exceptionRequestId: saved.id,
        blackoutId: blackout.id,
        resolveToken,
      },
    });

    const resolveUrl = this.buildResolveUrl(resolveToken, origin);
    const hardCodedSent = await this.emailAlertService.sendHardCodedAlert(
      orgId,
      HardCodedEmailAlertKey.BLACKOUT_EXCEPTION_REQUEST,
      {
        resolveUrl,
        requesterName: dspName,
        clientName,
        blackoutReason: blackout.reason,
        explanation: saved.explanation,
      },
      {
        sourceType: 'BLACKOUT_EXCEPTION',
        sourceId: saved.id,
      },
    );

    // Hard-coded alert is optional (must be activated + recipients assigned).
    // Fall back so admins still get an urgent email with the resolve link.
    if (hardCodedSent === 0) {
      await this.emailAdminsFallback({
        orgId,
        resolveUrl,
        dspName,
        clientName,
        blackoutReason: blackout.reason,
        explanation: saved.explanation,
      });
    }

    return successResponse(
      { id: saved.id, status: saved.status },
      'Blackout exception request submitted',
    );
  }

  async listPendingExceptions(user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    const rows = await this.exceptionRepository.find({
      where: { orgId, status: BlackoutExceptionStatus.PENDING },
      relations: { blackout: true, client: true, dsp: true },
      order: { createdAt: 'DESC' },
    });
    return successResponse(rows, 'Pending blackout exceptions fetched');
  }

  async approveException(id: string, user: AuthTokenPayload) {
    const orgId = this.assertOrg(user);
    const request = await this.exceptionRepository.findOne({
      where: { id, orgId },
      relations: { blackout: true, client: true, dsp: true },
    });
    if (!request) throw new NotFoundException('Exception request not found');
    if (request.status !== BlackoutExceptionStatus.PENDING) {
      throw new BadRequestException('Exception request is not pending');
    }

    request.status = BlackoutExceptionStatus.APPROVED;
    request.resolvedBy = user.id ?? null;
    request.resolvedAt = new Date();
    await this.exceptionRepository.save(request);
    await this.closeAdminAlert(request.id, user.id ?? null);

    const clientName = this.formatPersonName(
      request.client?.firstName,
      request.client?.lastName,
      'the client',
    );
    const blackoutReason = request.blackout?.reason?.trim() || 'blackout';

    await this.notifyDsp(
      request.dspId,
      orgId,
      'Blackout exception approved',
      `Your clock-in exception for ${clientName} during blackout "${blackoutReason}" was approved. You may start this shift once at any time while the blackout still applies.`,
    );

    return successResponse(
      { id: request.id, status: request.status },
      'Exception approved',
    );
  }

  async denyException(
    id: string,
    dto: DenyBlackoutExceptionDto,
    user: AuthTokenPayload,
  ) {
    const orgId = this.assertOrg(user);
    const request = await this.exceptionRepository.findOne({
      where: { id, orgId },
      relations: { blackout: true, client: true, dsp: true },
    });
    if (!request) throw new NotFoundException('Exception request not found');
    if (request.status !== BlackoutExceptionStatus.PENDING) {
      throw new BadRequestException('Exception request is not pending');
    }

    const denialReason = dto.denialReason.trim();
    request.status = BlackoutExceptionStatus.DENIED;
    request.denialReason = denialReason;
    request.resolvedBy = user.id ?? null;
    request.resolvedAt = new Date();
    await this.exceptionRepository.save(request);
    await this.closeAdminAlert(request.id, user.id ?? null);

    const clientName = this.formatPersonName(
      request.client?.firstName,
      request.client?.lastName,
      'the client',
    );
    const blackoutReason = request.blackout?.reason?.trim() || 'blackout';
    const message = `Your clock-in exception for ${clientName} during blackout "${blackoutReason}" was denied: ${denialReason}. Please call the office for further assistance.`;
    await this.notifyDsp(
      request.dspId,
      orgId,
      'Blackout exception denied',
      message,
    );

    return successResponse(
      { id: request.id, status: request.status },
      'Exception denied',
    );
  }

  async getResolveDetails(token: string, user: AuthTokenPayload) {
    const request = await this.findByToken(token);
    this.assertTokenUsable(request, user);
    return successResponse(request, 'Blackout exception details');
  }

  async approveByToken(token: string, user: AuthTokenPayload) {
    const request = await this.findByToken(token);
    this.assertTokenUsable(request, user);
    return this.approveException(request.id, user);
  }

  async denyByToken(
    token: string,
    dto: DenyBlackoutExceptionDto,
    user: AuthTokenPayload,
  ) {
    const request = await this.findByToken(token);
    this.assertTokenUsable(request, user);
    return this.denyException(request.id, dto, user);
  }

  private assertTokenUsable(
    request: BlackoutExceptionRequest,
    user: AuthTokenPayload,
  ): void {
    if (request.orgId !== user.org_id) {
      throw new ForbiddenException('Not authorized for this request');
    }
    if (request.tokenExpiresAt.getTime() < Date.now()) {
      throw new BadRequestException('This resolution link has expired.');
    }
  }

  private async findByToken(token: string) {
    const request = await this.exceptionRepository.findOne({
      where: { resolveToken: token },
      relations: { blackout: true, client: true, dsp: true },
    });
    if (!request) throw new NotFoundException('Exception request not found');
    return request;
  }

  private buildResolveUrl(token: string, origin?: string): string {
    const base =
      origin?.replace(/\/$/, '') ||
      process.env.FRONTEND_URL?.replace(/\/$/, '') ||
      '';
    return `${base}/blackout-exception/resolve/${token}`;
  }

  private async findBlackoutExceptionAdminRecipients(
    orgId: string,
    select: Array<'id' | 'email' | 'firstName' | 'lastName'> = ['id'],
  ) {
    return this.userRepository
      .createQueryBuilder('user')
      .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
        orgId,
      })
      .innerJoin('user.role', 'role')
      .leftJoin('role.permissions', 'permission')
      .where('user.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('user.deletedAt IS NULL')
      .andWhere(
        '(role.slug IN (:...roles) OR (permission.canView = true AND permission.module IN (:...modules)))',
        {
          roles: [Roles.ADMIN, Roles.SUPERADMIN],
          modules: [RbacModule.ACTION_CENTER, RbacModule.BLACKOUT_TIMES],
        },
      )
      .select(select.map((field) => `user.${field}`))
      .distinct(true)
      .getMany();
  }

  private async emailAdminsFallback(data: {
    orgId: string;
    resolveUrl: string;
    dspName: string;
    clientName: string;
    blackoutReason: string;
    explanation: string;
  }): Promise<void> {
    try {
      const admins = await this.findBlackoutExceptionAdminRecipients(
        data.orgId,
        ['id', 'email', 'firstName', 'lastName'],
      );

      const subject = 'Urgent: Blackout Clock-In Exception Request';
      const body = [
        `${data.dspName} requested clock-in during blackout "${data.blackoutReason}" for ${data.clientName}.`,
        '',
        `Explanation: ${data.explanation}`,
        '',
        data.resolveUrl
          ? `Review and Approve or Deny: ${data.resolveUrl}`
          : 'Open Blackout Times → Pending Exceptions to Approve or Deny.',
      ].join('\n');

      await Promise.all(
        admins
          .filter((admin) => Boolean(admin.email))
          .map((admin) =>
            this.mailService
              .sendRawMail({
                to: admin.email,
                subject,
                text: body,
                html: `<p>${body.replace(/\n/g, '<br/>')}</p>`,
              })
              .catch((error) => {
                this.logger.warn(
                  `Failed to email admin ${admin.id} about blackout exception: ${
                    error instanceof Error ? error.message : 'unknown error'
                  }`,
                );
              }),
          ),
      );
    } catch (error) {
      this.logger.warn(
        `Failed to send blackout admin email fallback: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  private async createUrgentAdminAlert(data: {
    orgId: string;
    title: string;
    details: string;
    dspId: string;
    clientId: string;
    context: Record<string, unknown>;
  }) {
    const saved = await this.actionItemRepository.save(
      this.actionItemRepository.create({
        orgId: data.orgId,
        type: ActionItemType.ALERT,
        alertType: AlertType.BLACKOUT_EXCEPTION_REQUEST,
        title: data.title,
        details: data.details,
        visitId: null,
        dspId: data.dspId,
        clientId: data.clientId,
        priority: ActionItemPriority.HIGH,
        context: data.context,
      }),
    );

    const adminUsers = await this.findBlackoutExceptionAdminRecipients(
      data.orgId,
    );

    if (adminUsers.length) {
      const exceptionRequestId =
        typeof data.context.exceptionRequestId === 'string'
          ? data.context.exceptionRequestId
          : null;
      let message = withActionCenterDeepLink(data.details, saved.id);
      if (exceptionRequestId) {
        message = withBlackoutExceptionDeepLink(message, exceptionRequestId);
      }
      await this.notificationService.saveAndEmitRequiredBulkNotifications(
        adminUsers.map((u) => ({
          userId: u.id,
          title: data.title,
          message,
          channel: actionCenterNotificationChannel(saved.id),
          event: NotificatinEvent.ACTION_CENTER_UPDATE,
          status: NotificationStatus.UNREAD,
        })),
      );
    }
  }

  /**
   * The alert is raised for every admin, so it is matched by the request id
   * stored in its context rather than by recipient.
   */
  private async closeAdminAlert(
    exceptionRequestId: string,
    resolvedBy: string | null,
  ): Promise<void> {
    try {
      await this.actionItemRepository
        .createQueryBuilder()
        .update(ActionItem)
        .set({
          status: ActionItemStatus.COMPLETED,
          acknowledgedBy: resolvedBy,
          acknowledgedAt: new Date(),
        })
        .where('alert_type = :alertType', {
          alertType: AlertType.BLACKOUT_EXCEPTION_REQUEST,
        })
        .andWhere("context ->> 'exceptionRequestId' = :exceptionRequestId", {
          exceptionRequestId,
        })
        .execute();
    } catch (error) {
      this.logger.warn(
        `Failed to close action item for blackout exception ${exceptionRequestId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  private formatPersonName(
    firstName?: string | null,
    lastName?: string | null,
    fallback = 'User',
  ): string {
    return `${firstName ?? ''} ${lastName ?? ''}`.trim() || fallback;
  }

  private async notifyDsp(
    dspId: string,
    _orgId: string,
    title: string,
    message: string,
  ) {
    // The decision is already persisted, so delivery problems must not fail the request.
    try {
      await this.notificationService.saveAndEmitRequiredNotification(dspId, {
        userId: dspId,
        title,
        message,
        event: NotificatinEvent.ACTION_CENTER_UPDATE,
        status: NotificationStatus.UNREAD,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to notify DSP ${dspId} of blackout decision: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }

    const dsp = await this.userRepository.findOne({
      where: { id: dspId },
      select: ['id', 'email', 'firstName', 'lastName'],
    });
    if (dsp?.email) {
      try {
        await this.mailService.sendRawMail({
          to: dsp.email,
          subject: title,
          text: message,
          html: `<p>${message}</p>`,
        });
      } catch (error) {
        this.logger.warn(
          `Failed to email DSP ${dspId} about blackout decision: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      }
    }
  }
}
