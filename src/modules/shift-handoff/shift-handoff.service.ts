import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import { AuthTokenPayload } from '@common/types';
import { requireOrgId } from '@common/tenant/org-context';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import {
  ShiftEvidence,
  ShiftEvidenceType,
} from '@modules/shift-evidence/entities/shift-evidence.entity';
import { User } from '@modules/user/entities/user.entity';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import {
  HandoffAcknowledgeResponseDto,
  HandoffRecapDto,
} from './dto/handoff-recap.dto';

const BREAK_LOG_STATUSES = new Set([
  'LUNCH_START',
  'LUNCH_END',
  'BREAK_START',
  'BREAK_END',
]);

@Injectable()
export class ShiftHandoffService {
  constructor(
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(ShiftCarePlanItem)
    private readonly itemRepo: Repository<ShiftCarePlanItem>,
    @InjectRepository(ShiftEvidence)
    private readonly evidenceRepo: Repository<ShiftEvidence>,
    @InjectRepository(VisitTrackingLog)
    private readonly trackingLogRepo: Repository<VisitTrackingLog>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async getHandoff(
    visitId: string,
    user: AuthTokenPayload,
  ): Promise<HandoffRecapDto> {
    const targetVisit = await this.visitRepo.findOne({
      where: { id: visitId, orgId: requireOrgId(user) },
      relations: ['patient'],
    });
    if (!targetVisit) {
      throw new NotFoundException('Shift not found');
    }
    if (user.role === Roles.DSP && targetVisit.dspId !== user.id) {
      throw new NotFoundException('Shift not found');
    }

    const sourceVisit = await this.resolveSourceVisit(targetVisit);
    if (!sourceVisit) {
      throw new NotFoundException('No handoff available for this shift');
    }

    return this.buildRecap(sourceVisit, targetVisit);
  }

  async acknowledgeHandoff(
    visitId: string,
    user: AuthTokenPayload,
  ): Promise<HandoffAcknowledgeResponseDto> {
    const targetVisit = await this.visitRepo.findOne({
      where: { id: visitId, orgId: requireOrgId(user) },
    });
    if (!targetVisit) {
      throw new NotFoundException('Shift not found');
    }
    if (user.role !== Roles.DSP || targetVisit.dspId !== user.id) {
      throw new ForbiddenException(
        'Only the assigned DSP can acknowledge handoff',
      );
    }
    if (!targetVisit.handoffSourceVisitId) {
      throw new NotFoundException('No handoff available for this shift');
    }
    if (targetVisit.handoffAcknowledgedAt) {
      return {
        acknowledgedAt: targetVisit.handoffAcknowledgedAt.toISOString(),
      };
    }

    const acknowledgedAt = new Date();
    await this.visitRepo.update(visitId, {
      handoffAcknowledgedAt: acknowledgedAt,
    });
    return { acknowledgedAt: acknowledgedAt.toISOString() };
  }

  async resolveSourceVisit(targetVisit: Visit): Promise<Visit | null> {
    const patient =
      targetVisit.patient ??
      (await this.patientRepo.findOne({
        where: { id: targetVisit.clientId },
        select: ['id', 'allowTwoToOneCare', 'firstName', 'lastName'],
      }));
    if (!patient?.allowTwoToOneCare) {
      return null;
    }

    if (!targetVisit.handoffSourceVisitId) {
      return null;
    }

    const linked = await this.visitRepo.findOne({
      where: {
        id: targetVisit.handoffSourceVisitId,
        clientId: targetVisit.clientId,
        deletedAt: IsNull(),
      },
      relations: ['dsp', 'patient'],
    });

    if (!linked || !this.isSourceShiftReadyForHandoff(linked)) {
      return null;
    }

    return linked;
  }

  private isSourceShiftReadyForHandoff(source: Visit): boolean {
    if (source.status === SHIFT_STATUS.RUNNING && !source.endedAt) {
      return false;
    }
    return source.status === SHIFT_STATUS.COMPLETED || source.endedAt != null;
  }

  async buildRecap(
    sourceVisit: Visit,
    targetVisit: Visit,
  ): Promise<HandoffRecapDto> {
    const sourceDsp =
      sourceVisit.dsp ??
      (await this.userRepo.findOne({
        where: { id: sourceVisit.dspId },
        select: ['id', 'firstName', 'lastName'],
      }));
    if (!sourceDsp) {
      throw new NotFoundException('Source shift DSP not found');
    }

    const patient =
      sourceVisit.patient ??
      targetVisit.patient ??
      (await this.patientRepo.findOne({
        where: { id: targetVisit.clientId },
        select: ['id', 'firstName', 'lastName'],
      }));

    const clientName = patient
      ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim() ||
        'Client'
      : 'Client';

    const items = await this.itemRepo.find({
      where: { visitId: sourceVisit.id, deletedAt: IsNull() },
      order: { label: 'ASC' },
    });

    const completed = items.filter((i) => i.status === 'COMPLETED').length;
    const skipped = items.filter((i) => i.status === 'SKIPPED').length;
    const pending = items.filter((i) => i.status === 'PENDING').length;

    const evidence = await this.evidenceRepo.find({
      where: {
        shiftId: sourceVisit.id,
        deletedAt: IsNull(),
      },
      order: { createdAt: 'ASC' },
    });

    const notes = evidence
      .filter(
        (row) =>
          row.type === ShiftEvidenceType.NOTEPAD ||
          row.type === ShiftEvidenceType.NOTE ||
          row.type === ShiftEvidenceType.VOICE,
      )
      .map((row) => ({
        id: row.id,
        type: row.type,
        content:
          row.type === ShiftEvidenceType.VOICE
            ? row.transcriptText || row.content || 'Voice note recorded'
            : row.content,
        transcriptText: row.transcriptText,
        createdAt: row.createdAt.toISOString(),
      }));

    const trackingLogs = await this.trackingLogRepo.find({
      where: { shiftId: sourceVisit.id },
      order: { timestamp: 'ASC' },
    });

    const breakLog = trackingLogs
      .filter((log) => BREAK_LOG_STATUSES.has(log.status))
      .map((log) => ({
        event: log.status,
        timestamp: log.timestamp.toISOString(),
      }));

    return {
      targetVisitId: targetVisit.id,
      sourceVisitId: sourceVisit.id,
      clientId: targetVisit.clientId,
      clientName,
      sourceDsp: {
        id: sourceDsp.id,
        firstName: sourceDsp.firstName ?? '',
        lastName: sourceDsp.lastName ?? '',
      },
      shiftWindow: {
        startedAt: sourceVisit.startedAt?.toISOString() ?? '',
        endedAt: sourceVisit.endedAt?.toISOString() ?? null,
      },
      carePlanSummary: {
        total: items.length,
        completed,
        skipped,
        pending,
        items: items.map((item) => ({
          id: item.id,
          label: item.label,
          status: item.status,
          comment: item.comment,
        })),
      },
      notes,
      breakLog,
      acknowledgedAt: targetVisit.handoffAcknowledgedAt?.toISOString() ?? null,
      generatedAt: new Date().toISOString(),
    };
  }
}
