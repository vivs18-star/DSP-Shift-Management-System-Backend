import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  FindOptionsWhere,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { Visit } from '@modules/visit/entities/visit.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  OfflineClockEvent,
  OfflineClockEventStatus,
} from './entities/offline-clock-event.entity';
import {
  OfflineClockEventDto,
  OfflineClockEventListQueryDto,
  OfflineClockSyncDto,
  ReviewOfflineClockEventDto,
} from './dto/offline-clock.dto';
import {
  GENERIC_OFFLINE_CLOCK_SYNC_ERROR,
  OfflineClockSyncResult,
  SHIFTLESS_PAIRING_WINDOW_MS,
  computeReviewFlags,
  isOfflineClockEventConflict,
} from './offline-clock.util';

export const DEFAULT_OFFLINE_CACHE_DAYS = 7;
/** Scheduled shifts that started up to this long ago still count as current. */
const CURRENT_SHIFT_LOOKBACK_MS = 12 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const CACHED_VISIT_FIELDS: (keyof Visit)[] = [
  'id',
  'clientId',
  'status',
  'scheduledStartAt',
  'scheduledEndAt',
  'startedAt',
  'endedAt',
  'dateOfService',
  'serviceType',
  'careSessionId',
  'scheduleId',
  'occurrenceDate',
  'updatedAt',
];

const CACHED_CLIENT_FIELDS: (keyof Patient)[] = [
  'id',
  'firstName',
  'lastName',
  'phone',
  'address',
  'buildingNumber',
  'apartmentNumber',
  'patientLatitude',
  'patientLongitude',
  'safeZones',
  'evvException',
  'updatedAt',
];

const ACTIVE_STATUSES = [SHIFT_STATUS.RUNNING, SHIFT_STATUS.PENDING_CLOCKIN];

@Injectable()
export class OfflineClockService {
  private readonly logger = new Logger(OfflineClockService.name);

  constructor(
    @InjectRepository(OfflineClockEvent)
    private readonly eventRepository: Repository<OfflineClockEvent>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepository: Repository<CaregiverPatient>,
  ) {}

  /**
   * Everything the device needs to work offline after launch: the DSP's
   * current and upcoming shifts, their assigned clients, and any clock
   * actions already synced but still awaiting review.
   */
  async getOfflineCache(
    user: AuthTokenPayload,
    days: number = DEFAULT_OFFLINE_CACHE_DAYS,
    now: Date = new Date(),
  ) {
    const { dspId, orgId } = this.requireIdentity(user);
    const windowStart = new Date(now.getTime() - CURRENT_SHIFT_LOOKBACK_MS);
    const windowEnd = new Date(now.getTime() + days * DAY_MS);

    const visits = await this.visitRepository.find({
      where: [
        {
          dspId,
          orgId,
          deletedAt: IsNull(),
          endedAt: IsNull(),
          status: In(ACTIVE_STATUSES),
        },
        {
          dspId,
          orgId,
          deletedAt: IsNull(),
          status: SHIFT_STATUS.SCHEDULED,
          scheduledStartAt: Between(windowStart, windowEnd),
        },
      ],
      select: CACHED_VISIT_FIELDS,
      order: { scheduledStartAt: 'ASC' },
    });

    const currentShifts: Visit[] = [];
    const upcomingShifts: Visit[] = [];
    for (const visit of visits) {
      if (this.isCurrentShift(visit, now)) currentShifts.push(visit);
      else upcomingShifts.push(visit);
    }

    const assignments = await this.caregiverPatientRepository.find({
      where: { userId: dspId, deletedAt: IsNull() },
      select: ['id', 'clientId', 'livesWithClient'],
    });
    const livesWith = new Map(
      assignments.map((a) => [a.clientId, a.livesWithClient]),
    );
    const assignedIds = new Set(assignments.map((a) => a.clientId));
    const clientIds = [
      ...new Set([...assignedIds, ...visits.map((v) => v.clientId)]),
    ];

    const patients = clientIds.length
      ? await this.patientRepository.find({
          where: { id: In(clientIds), orgId, deletedAt: IsNull() },
          select: CACHED_CLIENT_FIELDS,
        })
      : [];
    const clients = patients.map((patient) => ({
      ...patient,
      assigned: assignedIds.has(patient.id),
      livesWithClient: livesWith.get(patient.id) ?? false,
    }));

    const pendingClockEvents = await this.eventRepository.find({
      where: {
        dspId,
        orgId,
        status: OfflineClockEventStatus.PENDING_REVIEW,
      },
      order: { deviceCapturedAt: 'ASC' },
    });

    return {
      generatedAt: now.toISOString(),
      windowEnd: windowEnd.toISOString(),
      currentShifts,
      upcomingShifts,
      clients,
      pendingClockEvents,
    };
  }

  /**
   * Idempotent upload of queued offline clock actions. Each event is saved
   * independently, so one bad event never blocks the rest of the queue.
   * Saved events stay unofficial (OFFLINE_PENDING_REVIEW, isOfficial=false)
   * and never change the shift's official clock times or hours.
   */
  async syncClockEvents(
    dto: OfflineClockSyncDto,
    user: AuthTokenPayload,
    now: Date = new Date(),
  ): Promise<OfflineClockSyncResult[]> {
    const identity = this.requireIdentity(user);

    // Process in device-time order so a clock-in pairs with its clock-out,
    // but answer in request order.
    const ordered = dto.events
      .map((event, index) => ({ event, index }))
      .sort(
        (a, b) =>
          new Date(a.event.deviceCapturedAt).getTime() -
          new Date(b.event.deviceCapturedAt).getTime(),
      );

    const results: OfflineClockSyncResult[] = [];
    for (const { event, index } of ordered) {
      results[index] = await this.syncOne(event, user, identity, now);
    }
    return results;
  }

  listEvents(
    user: AuthTokenPayload,
    query: OfflineClockEventListQueryDto,
  ): Promise<OfflineClockEvent[]> {
    const { dspId, orgId } = this.requireIdentity(user);
    const where: FindOptionsWhere<OfflineClockEvent> = { orgId };
    if (user.role === Roles.DSP) where.dspId = dspId;
    else if (query.dspId) where.dspId = query.dspId;
    if (query.status) where.status = query.status;
    if (query.visitId) where.visitId = query.visitId;

    return this.eventRepository.find({
      where,
      order: { deviceCapturedAt: 'DESC' },
      take: 500,
    });
  }

  /**
   * Compliance decision on one offline event. Only a VALIDATED event is
   * official; applying it to EVV/payer submissions is the compliance
   * workflow's job.
   */
  async reviewEvent(
    id: string,
    dto: ReviewOfflineClockEventDto,
    user: AuthTokenPayload,
    now: Date = new Date(),
  ): Promise<OfflineClockEvent> {
    const { dspId: reviewerId, orgId } = this.requireIdentity(user);
    const event = await this.eventRepository.findOne({ where: { id, orgId } });
    if (!event) {
      throw new NotFoundException('Offline clock event not found');
    }
    if (event.status !== OfflineClockEventStatus.PENDING_REVIEW) {
      throw new BadRequestException(
        `Offline clock event was already reviewed (${event.status})`,
      );
    }
    event.status = dto.decision;
    event.isOfficial = dto.decision === OfflineClockEventStatus.VALIDATED;
    event.reviewedBy = reviewerId;
    event.reviewedAt = now;
    event.reviewNote = dto.note?.trim() || null;
    return this.eventRepository.save(event);
  }

  private async syncOne(
    event: OfflineClockEventDto,
    user: AuthTokenPayload,
    identity: { dspId: string; orgId: string },
    now: Date,
  ): Promise<OfflineClockSyncResult> {
    const { dspId, orgId } = identity;
    try {
      const existing = await this.findExisting(dspId, event.clientEventId);
      if (existing) return this.toResult(existing, 'duplicate');

      const { visit, clientId } = await this.resolveTarget(
        event,
        user,
        identity,
      );
      const deviceCapturedAt = new Date(event.deviceCapturedAt);
      const priorEvents = await this.findPriorEvents(
        dspId,
        orgId,
        visit,
        clientId,
        deviceCapturedAt,
      );
      const location = event.location;

      const reviewFlags = computeReviewFlags({
        action: event.action,
        deviceCapturedAt,
        hasLocation: Boolean(location),
        now,
        visit: visit
          ? {
              status: visit.status ?? null,
              startedAt: visit.startedAt ?? null,
              endedAt: visit.endedAt ?? null,
            }
          : null,
        priorEvents,
      });

      const entity = this.eventRepository.create({
        orgId,
        dspId,
        clientId,
        visitId: visit?.id ?? null,
        clientEventId: event.clientEventId,
        action: event.action,
        deviceCapturedAt,
        deviceTimezone: event.deviceTimezone?.trim() || null,
        locationAvailable: Boolean(location),
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        locationAccuracyMeters: location?.accuracyMeters ?? null,
        locationCapturedAt: location?.capturedAt
          ? new Date(location.capturedAt)
          : null,
        locationSource: location?.source ?? null,
        locationUnavailableReason: location
          ? null
          : event.locationUnavailableReason?.trim() || null,
        status: OfflineClockEventStatus.PENDING_REVIEW,
        isOfficial: false,
        reviewFlags,
      });

      try {
        const saved = await this.eventRepository.save(entity);
        return this.toResult(saved, 'accepted');
      } catch (error) {
        if (!isOfflineClockEventConflict(error)) throw error;
        const raced = await this.findExisting(dspId, event.clientEventId);
        if (!raced) throw error;
        return this.toResult(raced, 'duplicate');
      }
    } catch (error) {
      return this.toFailure(event.clientEventId, error);
    }
  }

  private findExisting(dspId: string, clientEventId: string) {
    return this.eventRepository.findOne({ where: { dspId, clientEventId } });
  }

  private async resolveTarget(
    event: OfflineClockEventDto,
    user: AuthTokenPayload,
    identity: { dspId: string; orgId: string },
  ): Promise<{ visit: Visit | null; clientId: string }> {
    const { dspId, orgId } = identity;
    if (event.visitId) {
      const visit = await this.visitRepository.findOne({
        where: { id: event.visitId, orgId },
        select: ['id', 'dspId', 'clientId', 'status', 'startedAt', 'endedAt'],
      });
      if (!visit) {
        throw new NotFoundException(`Shift "${event.visitId}" not found`);
      }
      if (visit.dspId !== dspId) {
        throw new ForbiddenException('Not your shift.');
      }
      if (event.clientId && event.clientId !== visit.clientId) {
        throw new BadRequestException(
          'clientId does not match the shift client',
        );
      }
      return { visit, clientId: visit.clientId };
    }

    if (!event.clientId) {
      throw new BadRequestException('visitId or clientId is required');
    }
    const patient = await this.patientRepository.findOne({
      where: { id: event.clientId, orgId },
      select: ['id'],
    });
    if (!patient) {
      throw new NotFoundException(`Client "${event.clientId}" not found`);
    }
    if (user.role === Roles.DSP) {
      const assignment = await this.caregiverPatientRepository.findOne({
        where: { userId: dspId, clientId: event.clientId },
        select: ['id'],
      });
      if (!assignment) {
        throw new ForbiddenException('You are not assigned to this client.');
      }
    }
    return { visit: null, clientId: event.clientId };
  }

  private findPriorEvents(
    dspId: string,
    orgId: string,
    visit: Visit | null,
    clientId: string,
    deviceCapturedAt: Date,
  ) {
    const base: FindOptionsWhere<OfflineClockEvent> = {
      dspId,
      orgId,
      status: Not(OfflineClockEventStatus.REJECTED),
    };
    const where: FindOptionsWhere<OfflineClockEvent> = visit
      ? { ...base, visitId: visit.id }
      : {
          ...base,
          clientId,
          visitId: IsNull(),
          deviceCapturedAt: Between(
            new Date(deviceCapturedAt.getTime() - SHIFTLESS_PAIRING_WINDOW_MS),
            new Date(deviceCapturedAt.getTime() + SHIFTLESS_PAIRING_WINDOW_MS),
          ),
        };
    return this.eventRepository.find({
      where,
      select: ['id', 'action', 'deviceCapturedAt'],
    });
  }

  private isCurrentShift(visit: Visit, now: Date): boolean {
    if (ACTIVE_STATUSES.includes(visit.status)) return true;
    const start = visit.scheduledStartAt
      ? new Date(visit.scheduledStartAt).getTime()
      : null;
    if (start === null || start > now.getTime()) return false;
    const end = visit.scheduledEndAt
      ? new Date(visit.scheduledEndAt).getTime()
      : null;
    return end === null || end >= now.getTime();
  }

  private requireIdentity(user: AuthTokenPayload) {
    if (!user?.id) throw new ForbiddenException('Access Denied');
    if (!user.org_id) throw new NotFoundException('Organization not found');
    return { dspId: user.id, orgId: user.org_id };
  }

  private toResult(
    event: OfflineClockEvent,
    outcome: 'accepted' | 'duplicate',
  ): OfflineClockSyncResult {
    return {
      clientEventId: event.clientEventId,
      outcome,
      id: event.id,
      status: event.status,
      isOfficial: event.isOfficial,
      reviewFlags: event.reviewFlags ?? [],
    };
  }

  private toFailure(
    clientEventId: string,
    error: unknown,
  ): OfflineClockSyncResult {
    if (error instanceof HttpException) {
      const httpStatus = error.getStatus();
      if (httpStatus >= 400 && httpStatus < 500) {
        return {
          clientEventId,
          outcome: 'rejected',
          id: null,
          status: null,
          isOfficial: false,
          reviewFlags: [],
          httpStatus,
          reason: error.message,
        };
      }
    }
    this.logger.error(
      `Offline clock sync failed for event ${clientEventId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return {
      clientEventId,
      outcome: 'failed',
      id: null,
      status: null,
      isOfficial: false,
      reviewFlags: [],
      httpStatus: null,
      reason: GENERIC_OFFLINE_CLOCK_SYNC_ERROR,
    };
  }
}
