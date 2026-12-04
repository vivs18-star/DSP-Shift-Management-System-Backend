import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { isUniqueViolation } from '@common/utils/unique-violation.util';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import { Visit } from './entities/visit.entity';
import { RecordBreakEventDto } from './dto/record-break-event.dto';
import { VisitService } from './visit.service';
import {
  BreakEventReceipt,
  MAX_CLIENT_CLOCK_SKEW_MS,
  OfflineBreakAction,
  VISIT_TRACKING_LOG_CLIENT_REQUEST_UNIQUE_INDEX,
  findBreakSequenceError,
  isOnBreak,
  resolveCapturedAt,
} from './offline-break.util';

/**
 * Records single break start / end events for a running shift (RG-MOB-10).
 * Events may arrive long after they happened, from a device that was offline,
 * and may be re-sent; a replayed `clientRequestId` returns the original receipt.
 */
@Injectable()
export class OfflineBreakService {
  private readonly logger = new Logger(OfflineBreakService.name);

  constructor(
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(VisitTrackingLog)
    private readonly trackingLogRepository: Repository<VisitTrackingLog>,
    private readonly visitService: VisitService,
  ) {}

  async recordBreakEvent(
    visitId: string,
    dto: RecordBreakEventDto,
    user: AuthTokenPayload,
    now: Date = new Date(),
  ): Promise<BreakEventReceipt> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.visitRepository.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const clientRequestId = dto.clientRequestId ?? null;
    if (clientRequestId) {
      const prior = await this.trackingLogRepository.findOne({
        where: { shiftId: visit.id, clientRequestId },
      });
      if (prior) return this.replayReceipt(prior, dto.action, visit.id);
    }

    if (visit.status !== SHIFT_STATUS.RUNNING) {
      throw new BadRequestException(
        'Breaks can only be recorded on a running shift.',
      );
    }

    const capturedAt = resolveCapturedAt(dto.clientCapturedAt, now);
    if (capturedAt.getTime() > now.getTime() + MAX_CLIENT_CLOCK_SKEW_MS) {
      throw new BadRequestException(
        'Break time is in the future. Check the device clock.',
      );
    }
    if (
      visit.startedAt &&
      capturedAt.getTime() < new Date(visit.startedAt).getTime()
    ) {
      throw new BadRequestException('Break time is before the shift started.');
    }

    const existingLogs = await this.trackingLogRepository.find({
      where: { shiftId: visit.id },
      order: { timestamp: 'ASC' },
    });
    const candidateLogs = [
      ...existingLogs,
      { status: dto.action, timestamp: capturedAt },
    ];
    const sequenceError = findBreakSequenceError(candidateLogs);
    if (sequenceError) {
      throw new BadRequestException(sequenceError);
    }

    let saved: VisitTrackingLog;
    try {
      saved = await this.trackingLogRepository.save(
        this.trackingLogRepository.create({
          shiftId: visit.id,
          status: dto.action,
          timestamp: capturedAt,
          latitude: dto.latitude != null ? String(dto.latitude) : undefined,
          longitude: dto.longitude != null ? String(dto.longitude) : undefined,
          clientRequestId,
        }),
      );
    } catch (error) {
      // Two uploads of the same queued event raced on the unique index.
      if (
        clientRequestId &&
        isUniqueViolation(error, VISIT_TRACKING_LOG_CLIENT_REQUEST_UNIQUE_INDEX)
      ) {
        const raced = await this.trackingLogRepository.findOne({
          where: { shiftId: visit.id, clientRequestId },
        });
        if (raced) return this.replayReceipt(raced, dto.action, visit.id);
      }
      throw error;
    }

    try {
      await this.visitService.refreshBreakIntervalsFromLogs(visit.id);
    } catch (error) {
      // The event is stored; intervals are rebuilt again at clock-out.
      this.logger.warn(
        `Break intervals not refreshed for visit ${visit.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    return this.toReceipt(saved, false, isOnBreak(candidateLogs));
  }

  private async replayReceipt(
    prior: VisitTrackingLog,
    action: OfflineBreakAction,
    visitId: string,
  ): Promise<BreakEventReceipt> {
    if (prior.status !== action) {
      throw new ConflictException(
        `This clientRequestId was already used for a ${prior.status} event.`,
      );
    }
    const logs = await this.trackingLogRepository.find({
      where: { shiftId: visitId },
      order: { timestamp: 'ASC' },
    });
    return this.toReceipt(prior, true, isOnBreak(logs));
  }

  private toReceipt(
    log: VisitTrackingLog,
    deduplicated: boolean,
    onBreak: boolean,
  ): BreakEventReceipt {
    return {
      syncStatus: 'synced',
      deduplicated,
      id: log.id,
      visitId: log.shiftId,
      action: log.status as OfflineBreakAction,
      clientRequestId: log.clientRequestId ?? null,
      capturedAt: new Date(log.timestamp).toISOString(),
      onBreak,
    };
  }
}
