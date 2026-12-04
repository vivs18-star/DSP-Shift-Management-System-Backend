import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { addDays } from 'date-fns';
import { In, Repository } from 'typeorm';
import { AuthTokenPayload } from '@common/types';
import { Roles, SHIFT_STATUS } from '@common/constants';
import { successResponse } from '@common/utils';
import { resolveEmailBaseUrl } from '@config/app.config';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { EmailAlertService } from '@modules/notification/email-alert/email-alert.service';
import { HardCodedEmailAlertKey } from '@modules/notification/email-alert/hard-coded-email-alert.registry';
import { EmailAlertHardCodedConfig } from '@modules/notification/email-alert/entities/email-alert-hard-coded-config.entity';
import { ShiftCarePlanService } from '@modules/shift-care-plan/shift-care-plan.service';
import { ShiftCarePlanItemStatus } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { VisitService } from '@modules/visit/visit.service';
import { User } from '@modules/user/entities/user.entity';
import { ActionItemService } from '@modules/action-item/action-item.service';
import {
  ApproveClockOutTimeChangeDto,
  CreateClockOutTimeChangeDto,
  CreateTimeCardAdjustmentDto,
  DenyTimeCardAdjustmentDto,
  RejectClockOutTimeChangeDto,
} from './dto/time-card-adjustment.dto';
import { TimeCardAdjustmentField } from './entities/time-card-adjustment-field.enum';
import { TimeCardAdjustmentRequest } from './entities/time-card-adjustment-request.entity';
import { TimeCardAdjustmentRequestSource } from './entities/time-card-adjustment-request-source.enum';
import { TimeCardAdjustmentStatus } from './entities/time-card-adjustment-status.enum';

const RESOLVE_TOKEN_TTL_DAYS = 7;

const START_TIME_CHANGE_REASONS = new Set([
  'Forgot to clock in at the beginning of shift',
  'Clocked in too early',
  'No internet service to clock in',
  'Created manually due to data entry error',
  'SPA not in place at time of service',
  'Exception granted',
  'eXPRS was unavailable',
]);

const END_TIME_CHANGE_REASONS = new Set([
  'Forgot to clock out at the end of shift',
  'No internet service to clock out',
  'Mistakenly clocked out',
  'Created manually due to data entry error',
  'SPA not in place at time of service',
  'Exception granted',
  'eXPRS was unavailable',
]);

type CareChecklistItemPatch = {
  itemId: string;
  status: ShiftCarePlanItemStatus;
  comment?: string;
};

@Injectable()
export class TimeCardAdjustmentService {
  constructor(
    @InjectRepository(TimeCardAdjustmentRequest)
    private readonly requestRepository: Repository<TimeCardAdjustmentRequest>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(EmailAlertHardCodedConfig)
    private readonly hardCodedConfigRepository: Repository<EmailAlertHardCodedConfig>,
    private readonly emailAlertService: EmailAlertService,
    private readonly visitService: VisitService,
    private readonly shiftCarePlanService: ShiftCarePlanService,
    private readonly auditLogsService: AuditLogsService,
    private readonly actionItemService: ActionItemService,
  ) {}

  async getEligibleShifts(user: AuthTokenPayload) {
    if (user.role !== Roles.DSP) {
      throw new ForbiddenException(
        'Only DSP users can request time card adjustments.',
      );
    }

    const visits = await this.visitRepository.find({
      where: {
        orgId: user.org_id,
        dspId: user.id,
        status: SHIFT_STATUS.COMPLETED,
      },
      relations: { patient: true },
      order: { startedAt: 'DESC' },
      select: {
        id: true,
        startedAt: true,
        endedAt: true,
        clientId: true,
        patient: {
          id: true,
          firstName: true,
          lastName: true,
        },
      },
    });

    const pendingVisitIds = await this.getPendingVisitIdsForVisits(
      visits.map((visit) => visit.id),
    );

    const rows = visits
      .filter((visit) => !pendingVisitIds.has(visit.id))
      .map((visit) => ({
        id: visit.id,
        startedAt: visit.startedAt,
        endedAt: visit.endedAt,
        clientId: visit.clientId,
        clientName:
          `${visit.patient?.firstName ?? ''} ${visit.patient?.lastName ?? ''}`.trim(),
      }));

    return successResponse(rows, 'Eligible shifts fetched successfully');
  }

  async getPendingVisitIds(
    user: AuthTokenPayload,
    visitIds?: string[],
    requestSource?: string,
  ) {
    const isDsp = user.role === Roles.DSP;
    const isAdmin = user.role === Roles.ADMIN || user.role === Roles.SUPERADMIN;

    if (!isDsp && !isAdmin) {
      throw new ForbiddenException(
        'You are not authorized to view pending adjustment tags.',
      );
    }

    let ids = visitIds?.length ? visitIds : [];

    if (isDsp) {
      ids = visitIds?.length
        ? visitIds
        : (
            await this.visitRepository.find({
              where: { orgId: user.org_id, dspId: user.id },
              select: { id: true },
            })
          ).map((visit) => visit.id);
    } else if (!ids.length) {
      return successResponse([], 'Pending adjustment visit IDs fetched');
    }

    const pendingIds = [
      ...(await this.getPendingVisitIdsForVisits(ids, requestSource)),
    ];
    return successResponse(pendingIds, 'Pending adjustment visit IDs fetched');
  }

  async create(
    dto: CreateTimeCardAdjustmentDto,
    user: AuthTokenPayload,
    origin?: string,
  ) {
    if (user.role !== Roles.DSP) {
      throw new ForbiddenException(
        'Only DSP users can request time card adjustments.',
      );
    }

    const visit = await this.visitRepository.findOne({
      where: { id: dto.visitId, orgId: user.org_id, dspId: user.id },
      relations: { patient: true },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    if (visit.status !== SHIFT_STATUS.COMPLETED) {
      throw new BadRequestException('Only completed shifts can be adjusted.');
    }

    const existingPending = await this.requestRepository.findOne({
      where: {
        visitId: visit.id,
        orgId: user.org_id,
        status: TimeCardAdjustmentStatus.PENDING,
      },
    });
    if (existingPending) {
      throw new BadRequestException(
        'This shift already has a pending time card adjustment request.',
      );
    }

    this.validateSubmission(dto);

    const resolveToken = randomUUID().replace(/-/g, '');
    const request = this.requestRepository.create({
      orgId: user.org_id!,
      visitId: visit.id,
      requestedByUserId: user.id!,
      fieldToChange: dto.fieldToChange,
      requestedValue: dto.requestedValue,
      explanation:
        dto.fieldToChange === TimeCardAdjustmentField.START_TIME ||
        dto.fieldToChange === TimeCardAdjustmentField.END_TIME
          ? null
          : (dto.explanation ?? null),
      timeChangeReason:
        dto.fieldToChange === TimeCardAdjustmentField.START_TIME ||
        dto.fieldToChange === TimeCardAdjustmentField.END_TIME
          ? (dto.timeChangeReason ?? null)
          : null,
      status: TimeCardAdjustmentStatus.PENDING,
      resolveToken,
      tokenExpiresAt: addDays(new Date(), RESOLVE_TOKEN_TTL_DAYS),
      requestSource: TimeCardAdjustmentRequestSource.MANUAL,
    });

    let saved: TimeCardAdjustmentRequest;
    try {
      saved = await this.requestRepository.save(request);
    } catch {
      throw new BadRequestException(
        'This shift already has a pending time card adjustment request.',
      );
    }

    const requester = await this.userRepository.findOne({
      where: { id: user.id },
      select: ['id', 'firstName', 'lastName'],
    });

    await this.emailAlertService.sendHardCodedAlert(
      user.org_id!,
      HardCodedEmailAlertKey.TIME_CARD_CHANGE_REQUEST,
      {
        resolveUrl: this.buildResolveUrl(resolveToken, origin),
        requesterName:
          `${requester?.firstName ?? ''} ${requester?.lastName ?? ''}`.trim(),
        clientName:
          `${visit.patient?.firstName ?? ''} ${visit.patient?.lastName ?? ''}`.trim(),
        fieldToChange: dto.fieldToChange,
        shiftDate: visit.startedAt?.toISOString() ?? '',
      },
      {
        sourceType: 'TIME_CARD_ADJUSTMENT',
        sourceId: saved.id,
      },
    );

    return successResponse(
      { id: saved.id, visitId: saved.visitId },
      'Time card adjustment request submitted successfully',
    );
  }

  async createClockOutTimeChangeRequest(
    dto: CreateClockOutTimeChangeDto,
    user: AuthTokenPayload,
  ) {
    if (user.role !== Roles.DSP) {
      throw new ForbiddenException(
        'Only DSP users can request clock-out time changes.',
      );
    }

    const visit = await this.visitRepository.findOne({
      where: { id: dto.visitId, orgId: user.org_id, dspId: user.id },
      relations: { patient: true },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    if (visit.status !== SHIFT_STATUS.COMPLETED) {
      throw new BadRequestException(
        'Only completed shifts can request clock-out time changes.',
      );
    }

    const existingPending = await this.requestRepository.findOne({
      where: {
        visitId: visit.id,
        orgId: user.org_id,
        status: TimeCardAdjustmentStatus.PENDING,
      },
    });
    if (existingPending) {
      throw new BadRequestException(
        'This shift already has a pending time card adjustment request.',
      );
    }

    this.validateClockOutTimeChangeSubmission(dto, visit);

    const resolveToken = randomUUID().replace(/-/g, '');
    const request = this.requestRepository.create({
      orgId: user.org_id!,
      visitId: visit.id,
      requestedByUserId: user.id!,
      fieldToChange: TimeCardAdjustmentField.END_TIME,
      requestedValue: { endedAt: dto.requestedEndedAt },
      explanation: null,
      timeChangeReason: dto.timeChangeReason.trim(),
      status: TimeCardAdjustmentStatus.PENDING,
      resolveToken,
      tokenExpiresAt: addDays(new Date(), RESOLVE_TOKEN_TTL_DAYS),
      requestSource: TimeCardAdjustmentRequestSource.CLOCK_OUT,
    });

    let saved: TimeCardAdjustmentRequest;
    try {
      saved = await this.requestRepository.save(request);
    } catch {
      throw new BadRequestException(
        'This shift already has a pending time card adjustment request.',
      );
    }

    const requester = await this.userRepository.findOne({
      where: { id: user.id },
      select: ['id', 'firstName', 'lastName'],
    });

    await this.actionItemService.createClockoutTimeChangeTask({
      orgId: user.org_id!,
      visitId: visit.id,
      dspId: visit.dspId,
      clientId: visit.clientId,
      adjustmentRequestId: saved.id,
      currentEndedAt: visit.endedAt,
      requestedEndedAt: new Date(dto.requestedEndedAt),
      timeChangeReason: dto.timeChangeReason.trim(),
      dspName:
        `${requester?.firstName ?? ''} ${requester?.lastName ?? ''}`.trim(),
      clientName:
        `${visit.patient?.firstName ?? ''} ${visit.patient?.lastName ?? ''}`.trim(),
    });

    return successResponse(
      { id: saved.id, visitId: saved.visitId },
      'Clock-out time change request submitted successfully',
    );
  }

  async approveFromActionCenter(
    id: string,
    dto: ApproveClockOutTimeChangeDto,
    user: AuthTokenPayload,
  ) {
    const request = await this.findClockOutTimeChangeRequest(id, user);
    const visit = await this.visitRepository.findOne({
      where: { id: request.visitId, orgId: user.org_id },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    const approvedEndedAt = dto.approvedEndedAt
      ? new Date(dto.approvedEndedAt)
      : new Date(String(request.requestedValue.endedAt));

    this.validateApprovedClockOutTime(approvedEndedAt, visit);

    await this.visitService.applyTimeCardAdjustmentUpdate(
      visit.id,
      { endedAt: approvedEndedAt },
      user.id!,
    );
    await this.visitRepository.update(
      { id: visit.id },
      { endedAtEditedAt: new Date() },
    );

    request.status = TimeCardAdjustmentStatus.IMPLEMENTED;
    request.resolvedByUserId = user.id!;
    request.resolvedAt = new Date();
    await this.requestRepository.save(request);

    await this.actionItemService.resolveClockoutTimeChangeTask(
      request.id,
      'APPROVED',
      user.id!,
    );

    await this.writeAuditLog('CLOCKOUT_TIME_CHANGE_APPROVED', user, request, {
      approvedEndedAt: approvedEndedAt.toISOString(),
    });

    return successResponse(
      { id: request.id, status: request.status },
      'Clock-out time change approved successfully',
    );
  }

  async rejectFromActionCenter(
    id: string,
    dto: RejectClockOutTimeChangeDto,
    user: AuthTokenPayload,
  ) {
    const request = await this.findClockOutTimeChangeRequest(id, user);

    request.status = TimeCardAdjustmentStatus.DENIED;
    request.denialReason = dto.denialReason.trim();
    request.resolvedByUserId = user.id!;
    request.resolvedAt = new Date();
    await this.requestRepository.save(request);

    await this.actionItemService.resolveClockoutTimeChangeTask(
      request.id,
      'REJECTED',
      user.id!,
    );

    await this.writeAuditLog('CLOCKOUT_TIME_CHANGE_REJECTED', user, request, {
      denialReason: request.denialReason,
    });

    return successResponse(
      { id: request.id, status: request.status },
      'Clock-out time change rejected successfully',
    );
  }

  async getResolveDetails(token: string, user: AuthTokenPayload) {
    const request = await this.findRequestByToken(token, user);
    if (request.tokenExpiresAt.getTime() < Date.now()) {
      throw new BadRequestException('This resolution link has expired.');
    }
    await this.assertAssignedResolver(user);

    const visit = await this.visitRepository.findOne({
      where: { id: request.visitId, orgId: user.org_id },
      relations: { patient: true },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    const requester = await this.userRepository.findOne({
      where: { id: request.requestedByUserId },
      select: ['id', 'firstName', 'lastName', 'email'],
    });

    return successResponse(
      this.toResolvePayload(request, visit, requester),
      'Time card adjustment request fetched successfully',
    );
  }

  async deny(
    token: string,
    dto: DenyTimeCardAdjustmentDto,
    user: AuthTokenPayload,
  ) {
    const request = await this.findResolvableRequest(token, user);
    await this.assertAssignedResolver(user);

    request.status = TimeCardAdjustmentStatus.DENIED;
    request.denialReason = dto.denialReason.trim();
    request.resolvedByUserId = user.id!;
    request.resolvedAt = new Date();
    await this.requestRepository.save(request);

    await this.writeAuditLog('TIME_CARD_ADJUSTMENT_DENIED', user, request, {
      denialReason: request.denialReason,
    });

    return successResponse(
      { id: request.id, status: request.status },
      'Time card adjustment request denied',
    );
  }

  async implement(token: string, user: AuthTokenPayload) {
    const request = await this.findResolvableRequest(token, user);
    await this.assertAssignedResolver(user);

    const visit = await this.visitRepository.findOne({
      where: { id: request.visitId, orgId: user.org_id },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }

    await this.applyRequestedChange(request, visit, user);

    request.status = TimeCardAdjustmentStatus.IMPLEMENTED;
    request.resolvedByUserId = user.id!;
    request.resolvedAt = new Date();
    await this.requestRepository.save(request);

    await this.writeAuditLog('TIME_CARD_ADJUSTMENT_IMPLEMENTED', user, request);

    return successResponse(
      { id: request.id, status: request.status },
      'Time card adjustment implemented successfully',
    );
  }

  private async getPendingVisitIdsForVisits(
    visitIds: string[],
    requestSource?: string,
  ) {
    if (!visitIds.length) return new Set<string>();

    const where: {
      visitId: ReturnType<typeof In>;
      status: TimeCardAdjustmentStatus;
      requestSource?: TimeCardAdjustmentRequestSource;
    } = {
      visitId: In(visitIds),
      status: TimeCardAdjustmentStatus.PENDING,
    };

    if (
      requestSource === TimeCardAdjustmentRequestSource.MANUAL ||
      requestSource === TimeCardAdjustmentRequestSource.CLOCK_OUT
    ) {
      where.requestSource = requestSource;
    }

    const rows = await this.requestRepository.find({
      where,
      select: { visitId: true },
    });

    return new Set(rows.map((row) => row.visitId));
  }

  private validateSubmission(dto: CreateTimeCardAdjustmentDto) {
    if (
      dto.fieldToChange === TimeCardAdjustmentField.START_TIME ||
      dto.fieldToChange === TimeCardAdjustmentField.END_TIME
    ) {
      const reason = dto.timeChangeReason?.trim();
      if (!reason) {
        throw new BadRequestException('A time change reason is required.');
      }
      const allowed =
        dto.fieldToChange === TimeCardAdjustmentField.START_TIME
          ? START_TIME_CHANGE_REASONS
          : END_TIME_CHANGE_REASONS;
      if (!allowed.has(reason)) {
        throw new BadRequestException('Invalid time change reason selected.');
      }
      if (dto.fieldToChange === TimeCardAdjustmentField.START_TIME) {
        this.assertIsoDate(dto.requestedValue.startedAt, 'startedAt');
      } else {
        this.assertIsoDate(dto.requestedValue.endedAt, 'endedAt');
      }
      return;
    }

    if (!dto.explanation?.trim()) {
      throw new BadRequestException('An explanation is required.');
    }

    switch (dto.fieldToChange) {
      case TimeCardAdjustmentField.GPS:
        this.assertGpsValue(dto.requestedValue);
        break;
      case TimeCardAdjustmentField.NOTES:
        if (typeof dto.requestedValue.notes !== 'string') {
          throw new BadRequestException('Notes value is required.');
        }
        break;
      case TimeCardAdjustmentField.CARE_CHECKLIST:
        this.assertCareChecklistValue(dto.requestedValue);
        break;
      default:
        throw new BadRequestException('Unsupported adjustment field.');
    }
  }

  private assertGpsValue(value: Record<string, unknown>) {
    const latitude = Number(value.latitude);
    const longitude = Number(value.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new BadRequestException(
        'Valid latitude and longitude are required.',
      );
    }
    if (
      value.gpsAccuracy != null &&
      !Number.isFinite(Number(value.gpsAccuracy))
    ) {
      throw new BadRequestException(
        'GPS accuracy must be a number when provided.',
      );
    }
  }

  private assertIsoDate(value: unknown, fieldName: string) {
    if (typeof value !== 'string' || Number.isNaN(new Date(value).getTime())) {
      throw new BadRequestException(`A valid ${fieldName} value is required.`);
    }
  }

  private assertCareChecklistValue(value: Record<string, unknown>) {
    const items = value.items;
    if (!Array.isArray(items) || !items.length) {
      throw new BadRequestException(
        'At least one care checklist item is required.',
      );
    }
    for (const item of items as CareChecklistItemPatch[]) {
      if (!item?.itemId || !item?.status) {
        throw new BadRequestException('Invalid care checklist item payload.');
      }
    }
  }

  private validateClockOutTimeChangeSubmission(
    dto: CreateClockOutTimeChangeDto,
    visit: Visit,
  ) {
    const reason = dto.timeChangeReason?.trim();
    if (!reason) {
      throw new BadRequestException('A time change reason is required.');
    }
    if (!END_TIME_CHANGE_REASONS.has(reason)) {
      throw new BadRequestException('Invalid time change reason selected.');
    }

    const requestedEndedAt = new Date(dto.requestedEndedAt);
    if (Number.isNaN(requestedEndedAt.getTime())) {
      throw new BadRequestException(
        'A valid requested clock-out time is required.',
      );
    }

    this.validateApprovedClockOutTime(requestedEndedAt, visit);

    if (
      visit.endedAt &&
      requestedEndedAt.getTime() === new Date(visit.endedAt).getTime()
    ) {
      throw new BadRequestException(
        'Requested clock-out time must differ from the recorded clock-out time.',
      );
    }
  }

  private validateApprovedClockOutTime(approvedEndedAt: Date, visit: Visit) {
    if (Number.isNaN(approvedEndedAt.getTime())) {
      throw new BadRequestException(
        'A valid approved clock-out time is required.',
      );
    }
    if (
      visit.startedAt &&
      approvedEndedAt.getTime() < visit.startedAt.getTime()
    ) {
      throw new BadRequestException(
        'Requested clock-out time cannot be before clock-in time.',
      );
    }
    if (approvedEndedAt.getTime() > Date.now()) {
      throw new BadRequestException(
        'Requested clock-out time cannot be in the future.',
      );
    }
  }

  private async findClockOutTimeChangeRequest(
    id: string,
    user: AuthTokenPayload,
  ) {
    if (user.role !== Roles.ADMIN && user.role !== Roles.SUPERADMIN) {
      throw new ForbiddenException(
        'Only administrators can review clock-out time change requests.',
      );
    }

    const request = await this.requestRepository.findOne({
      where: { id, orgId: user.org_id },
    });
    if (!request) {
      throw new NotFoundException('Clock-out time change request not found');
    }
    if (request.requestSource !== TimeCardAdjustmentRequestSource.CLOCK_OUT) {
      throw new BadRequestException('Invalid clock-out time change request.');
    }
    if (request.status !== TimeCardAdjustmentStatus.PENDING) {
      throw new BadRequestException(
        'This clock-out time change request has already been resolved.',
      );
    }
    return request;
  }

  private async findRequestByToken(token: string, user: AuthTokenPayload) {
    const request = await this.requestRepository.findOne({
      where: { resolveToken: token },
    });
    // Compared here rather than in `where`: TypeORM ignores undefined
    // conditions, so a session without org_id would match every org.
    if (!request || request.orgId !== user.org_id) {
      throw new NotFoundException('Time card adjustment request not found');
    }
    return request;
  }

  private async findResolvableRequest(token: string, user: AuthTokenPayload) {
    const request = await this.findRequestByToken(token, user);
    if (request.status !== TimeCardAdjustmentStatus.PENDING) {
      throw new BadRequestException(
        'This time card adjustment request has already been resolved.',
      );
    }
    if (request.tokenExpiresAt.getTime() < Date.now()) {
      throw new BadRequestException('This resolution link has expired.');
    }
    return request;
  }

  private async assertAssignedResolver(user: AuthTokenPayload) {
    const config = await this.hardCodedConfigRepository.findOne({
      where: {
        orgId: user.org_id,
        alertKey: HardCodedEmailAlertKey.TIME_CARD_CHANGE_REQUEST,
        isActive: true,
      },
    });
    if (!config?.manualUserIds?.includes(user.id!)) {
      throw new ForbiddenException(
        'You are not authorized to resolve time card adjustment requests.',
      );
    }
  }

  private async applyRequestedChange(
    request: TimeCardAdjustmentRequest,
    visit: Visit,
    actor: AuthTokenPayload,
  ) {
    switch (request.fieldToChange) {
      case TimeCardAdjustmentField.GPS:
        await this.visitService.applyTimeCardAdjustmentUpdate(
          visit.id,
          {
            latitude: Number(request.requestedValue.latitude),
            longitude: Number(request.requestedValue.longitude),
            gpsAccuracy:
              request.requestedValue.gpsAccuracy != null
                ? Number(request.requestedValue.gpsAccuracy)
                : visit.gpsAccuracy,
          },
          actor.id!,
        );
        break;
      case TimeCardAdjustmentField.NOTES: {
        const notes =
          typeof request.requestedValue.notes === 'string'
            ? request.requestedValue.notes
            : '';
        await this.visitService.applyTimeCardAdjustmentUpdate(
          visit.id,
          { notes },
          actor.id!,
        );
        break;
      }
      case TimeCardAdjustmentField.START_TIME:
        await this.visitService.applyTimeCardAdjustmentUpdate(
          visit.id,
          {
            startedAt: new Date(String(request.requestedValue.startedAt)),
          },
          actor.id!,
        );
        break;
      case TimeCardAdjustmentField.END_TIME:
        await this.visitService.applyTimeCardAdjustmentUpdate(
          visit.id,
          {
            endedAt: new Date(String(request.requestedValue.endedAt)),
          },
          actor.id!,
        );
        break;
      case TimeCardAdjustmentField.CARE_CHECKLIST:
        await this.applyCareChecklistChanges(request, actor);
        break;
      default:
        throw new BadRequestException('Unsupported adjustment field.');
    }
  }

  private async applyCareChecklistChanges(
    request: TimeCardAdjustmentRequest,
    actor: AuthTokenPayload,
  ) {
    const items = request.requestedValue.items as CareChecklistItemPatch[];
    const nowIso = new Date().toISOString();
    for (const item of items) {
      await this.shiftCarePlanService.updateItem(
        item.itemId,
        {
          status: item.status,
          comment: item.comment,
          completedAt:
            item.status === ShiftCarePlanItemStatus.PENDING
              ? undefined
              : nowIso,
          clientUpdatedAt: nowIso,
        },
        actor,
      );
    }
  }

  private async writeAuditLog(
    operationType: string,
    user: AuthTokenPayload,
    request: TimeCardAdjustmentRequest,
    extra?: Record<string, unknown>,
  ) {
    await this.auditLogsService.log({
      serviceName: 'time_card_adjustment',
      operationType,
      requestUrl: `/time-card-adjustments/resolve/${request.resolveToken}`,
      requestMethod: 'POST',
      requestBody: JSON.stringify({
        requestId: request.id,
        visitId: request.visitId,
        requestedByUserId: request.requestedByUserId,
        fieldToChange: request.fieldToChange,
        requestedValue: request.requestedValue,
        explanation: request.explanation,
        timeChangeReason: request.timeChangeReason,
        ...extra,
      }),
      responseStatusCode: 200,
      success: true,
      actorUserId: user.id,
      orgId: user.org_id,
    });
  }

  private buildResolveUrl(token: string, origin?: string) {
    return `${resolveEmailBaseUrl(origin)}/time-card-adjustment/resolve/${token}`;
  }

  private toResolvePayload(
    request: TimeCardAdjustmentRequest,
    visit: Visit,
    requester: User | null,
  ) {
    return {
      id: request.id,
      visitId: request.visitId,
      status: request.status,
      fieldToChange: request.fieldToChange,
      requestedValue: request.requestedValue,
      explanation: request.explanation,
      timeChangeReason: request.timeChangeReason,
      createdAt: request.createdAt,
      tokenExpiresAt: request.tokenExpiresAt,
      shift: {
        id: visit.id,
        startedAt: visit.startedAt,
        endedAt: visit.endedAt,
        notes: visit.notes,
        latitude: visit.latitude,
        longitude: visit.longitude,
        gpsAccuracy: visit.gpsAccuracy,
        address: visit.address,
        clientName:
          `${visit.patient?.firstName ?? ''} ${visit.patient?.lastName ?? ''}`.trim(),
      },
      requester: requester
        ? {
            id: requester.id,
            firstName: requester.firstName,
            lastName: requester.lastName,
          }
        : null,
    };
  }
}
