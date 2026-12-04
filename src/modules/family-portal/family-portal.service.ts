import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { isFamilyPortalRole, Roles, SHIFT_STATUS } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { combineName, successResponse } from '@common/utils';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { Organization } from '@modules/organization/entities/organization.entity';
import { PatientHoursService } from '@modules/patient/patient-hours.service';
import { Patient } from '@modules/patient/entities/patient.entity';
import {
  SupportTicketCategory,
  SupportTicketPriority,
} from '@modules/support-tickets/constants/support-ticket.constants';
import { SupportTicket } from '@modules/support-tickets/entities/support-ticket.entity';
import { SupportTicketsService } from '@modules/support-tickets/support-tickets.service';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { VisitBreakType } from '@modules/visit/entities/visit-break-interval.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { FamilyReportNoteDto } from './dto/family-report-note.dto';
import { UpsertFamilyShiftFreeformNoteDto } from './dto/family-shift-freeform-note.dto';
import {
  FamilyShiftFreeformNote,
  FamilyShiftFreeformNoteScope,
} from './entities/family-shift-freeform-note.entity';

const LIST_STATUSES = [
  SHIFT_STATUS.RUNNING,
  SHIFT_STATUS.COMPLETED,
  SHIFT_STATUS.APPROVED,
  SHIFT_STATUS.IN_REVIEW,
  SHIFT_STATUS.REJECTED,
];

const COMPLETED_STATUSES = [
  SHIFT_STATUS.COMPLETED,
  SHIFT_STATUS.APPROVED,
  SHIFT_STATUS.IN_REVIEW,
  SHIFT_STATUS.REJECTED,
];

export type FamilyShiftFreeformNoteDto = {
  id: string;
  noteScope: FamilyShiftFreeformNoteScope;
  shiftCarePlanItemId: string | null;
  shiftCarePlanItemLabel: string | null;
  authorUserId: string;
  authorName: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
};

export type FamilyShiftNoteDto = {
  visitId: string;
  dspId: string;
  dspName: string;
  clientId: string;
  clientName: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  address: string | null;
  notes: string | null;
  aiSummary: string | null;
};

export type FamilyShiftDetailDto = FamilyShiftNoteDto & {
  lunchDurationSeconds: number;
  breakDurationSeconds: number;
  gpsAccuracy: string | null;
  filePaths: string[];
  clientPresent: boolean | null;
  clientPresentNote: string | null;
  medicationReviewed: boolean | null;
  medicationReviewedNote: string | null;
  safetyCheck: boolean | null;
  safetyCheckNote: string | null;
  followUp: boolean | null;
  followUpNote: string | null;
  attestation: boolean | null;
  attestationName: string | null;
  signature: string | null;
  documentationStatus: string | null;
  rejectionReason: string | null;
  careSessionId: string | null;
  hadTwoToOneCare: boolean;
  familyFreeformNotes: FamilyShiftFreeformNoteDto[];
};

export type FamilyReportedIssueDto = {
  id: string;
  dspName: string | null;
  clientName: string | null;
  message: string;
  createdAt: string;
  status: string;
};

export type FamilyClientMonthlyUsageDto = {
  clientId: string;
  clientName: string;
  month: string;
  /** RG Allocated Balance — month-specific remaining hours. */
  availableHours: number;
  clientTotalAllocatedHours: number;
  hoursUsed: number;
  /** Remaining mileage allotment for the month — matches Admin client profile. */
  availableMiles: number;
  totalMileage: number;
  mileageAllowed: boolean;
};

function currentMonthKey(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function monthRangeUtc(monthKey: string): { start: Date; end: Date } {
  const [year, month] = monthKey.split('-').map(Number);
  return {
    start: new Date(Date.UTC(year, month - 1, 1)),
    end: new Date(Date.UTC(year, month, 1)),
  };
}

@Injectable()
export class FamilyPortalService {
  constructor(
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepository: Repository<CaregiverPatient>,
    @InjectRepository(ResponsiblePartyPatient)
    private readonly responsiblePartyPatientRepository: Repository<ResponsiblePartyPatient>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(SupportTicket)
    private readonly supportTicketRepository: Repository<SupportTicket>,
    @InjectRepository(FamilyShiftFreeformNote)
    private readonly familyShiftFreeformNoteRepository: Repository<FamilyShiftFreeformNote>,
    @InjectRepository(ShiftCarePlanItem)
    private readonly shiftCarePlanItemRepository: Repository<ShiftCarePlanItem>,
    private readonly supportTicketsService: SupportTicketsService,
    private readonly patientHoursService: PatientHoursService,
  ) {}

  private requireUserId(user: AuthTokenPayload): string {
    if (!user.id) {
      throw new ForbiddenException('User not found');
    }
    return user.id;
  }

  private async assertFamilyUser(user: AuthTokenPayload): Promise<string> {
    const userId = this.requireUserId(user);
    const dbUser = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['role'],
    });
    if (!dbUser?.role || !isFamilyPortalRole(dbUser.role.slug)) {
      throw new ForbiddenException('Family portal access only');
    }
    const orgId = user.org_id;
    if (!orgId) {
      throw new ForbiddenException('Organization not found');
    }
    return orgId;
  }

  private async getAssignedClientId(userId: string): Promise<string> {
    const dbUser = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['role'],
    });

    if (dbUser?.role?.slug === Roles.RESPONSIBLE_PARTY) {
      const link = await this.responsiblePartyPatientRepository.findOne({
        where: { userId },
        order: { createdAt: 'ASC' },
      });
      if (!link?.clientId) {
        throw new NotFoundException(
          'No client assigned to this designated representative',
        );
      }
      return link.clientId;
    }

    const link = await this.caregiverPatientRepository.findOne({
      where: { userId },
      relations: ['patient'],
    });
    if (!link?.clientId) {
      throw new NotFoundException('No client assigned to this family user');
    }
    return link.clientId;
  }

  private resolveNoteScope(
    note: FamilyShiftFreeformNote,
  ): FamilyShiftFreeformNoteScope {
    if (note.noteScope) {
      return note.noteScope;
    }
    return note.shiftCarePlanItemId
      ? FamilyShiftFreeformNoteScope.ITEM
      : FamilyShiftFreeformNoteScope.SHIFT;
  }

  private mapFreeformNote(
    note: FamilyShiftFreeformNote,
  ): FamilyShiftFreeformNoteDto {
    const noteScope = this.resolveNoteScope(note);
    return {
      id: note.id,
      noteScope,
      shiftCarePlanItemId: note.shiftCarePlanItemId,
      shiftCarePlanItemLabel: note.shiftCarePlanItem?.label ?? null,
      authorUserId: note.authorUserId,
      authorName: note.authorUser
        ? combineName({
            names: [
              note.authorUser.firstName ?? '',
              note.authorUser.lastName ?? '',
            ],
          }).trim() || null
        : null,
      content: note.content,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
    };
  }

  private async getFamilyFreeformNotesForVisit(
    visitId: string,
    authorUserId?: string,
  ): Promise<FamilyShiftFreeformNoteDto[]> {
    const notes = await this.familyShiftFreeformNoteRepository.find({
      where: authorUserId ? { visitId, authorUserId } : { visitId },
      relations: ['shiftCarePlanItem', 'authorUser'],
      order: { createdAt: 'ASC' },
    });
    return notes.map((note) => this.mapFreeformNote(note));
  }

  private mapVisitToNote(visit: Visit): FamilyShiftNoteDto {
    const dsp = visit.dsp;
    const patient = visit.patient;
    return {
      visitId: visit.id,
      dspId: visit.dspId,
      dspName: combineName({
        names: [dsp?.firstName ?? '', dsp?.lastName ?? ''],
      }).trim(),
      clientId: visit.clientId,
      clientName: combineName({
        names: [patient?.firstName ?? '', patient?.lastName ?? ''],
      }).trim(),
      status: visit.status,
      startedAt: visit.startedAt?.toISOString() ?? null,
      endedAt: visit.endedAt?.toISOString() ?? null,
      address: visit.address ?? null,
      notes: visit.notes ?? null,
      aiSummary: visit.aiSummary ?? null,
    };
  }

  private computeBreakDurations(visit: Visit): {
    lunchDurationSeconds: number;
    breakDurationSeconds: number;
  } {
    const intervals = visit.breakIntervals ?? [];
    const sumByType = (type: VisitBreakType) =>
      intervals
        .filter((interval) => interval.type === type)
        .reduce((total, interval) => {
          const start = new Date(interval.startedAt).getTime();
          const end = new Date(interval.endedAt).getTime();
          return total + Math.max(0, Math.floor((end - start) / 1000));
        }, 0);

    return {
      lunchDurationSeconds: sumByType(VisitBreakType.LUNCH),
      breakDurationSeconds: sumByType(VisitBreakType.BREAK),
    };
  }

  private mapVisitToDetail(
    visit: Visit,
    familyFreeformNotes: FamilyShiftFreeformNoteDto[],
  ): FamilyShiftDetailDto {
    const breakDurations = this.computeBreakDurations(visit);
    return {
      ...this.mapVisitToNote(visit),
      ...breakDurations,
      gpsAccuracy: visit.gpsAccuracy != null ? String(visit.gpsAccuracy) : null,
      filePaths: visit.filePaths ?? [],
      clientPresent: visit.clientPresent ?? null,
      clientPresentNote: visit.clientPresentNote ?? null,
      medicationReviewed: visit.medicationReviewed ?? null,
      medicationReviewedNote: visit.medicationReviewedNote ?? null,
      safetyCheck: visit.safetyCheck ?? null,
      safetyCheckNote: visit.safetyCheckNote ?? null,
      followUp: visit.followUp ?? null,
      followUpNote: visit.followUpNote ?? null,
      attestation: visit.attestation ?? null,
      attestationName: visit.attestationName ?? null,
      signature: visit.signature ?? null,
      documentationStatus: visit.documentationStatus ?? null,
      rejectionReason: visit.rejectionReason ?? null,
      careSessionId: visit.careSessionId ?? null,
      hadTwoToOneCare: false,
      familyFreeformNotes,
    };
  }

  private async assertVisitForClient(
    user: AuthTokenPayload,
    visitId: string,
  ): Promise<{ orgId: string; clientId: string; visit: Visit }> {
    const orgId = await this.assertFamilyUser(user);
    const userId = this.requireUserId(user);
    const clientId = await this.getAssignedClientId(userId);

    const visit = await this.visitRepository.findOne({
      where: { id: visitId, clientId, orgId },
      relations: ['dsp', 'patient', 'breakIntervals'],
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    return { orgId, clientId, visit };
  }

  async getPortalContext(user: AuthTokenPayload) {
    const orgId = await this.assertFamilyUser(user);
    const userId = this.requireUserId(user);
    const clientId = await this.getAssignedClientId(userId);

    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
      select: { id: true, firstName: true, lastName: true },
    });
    const clientName = patient
      ? combineName({
          names: [patient.firstName ?? '', patient.lastName ?? ''],
        }).trim()
      : '';

    const currentVisit = await this.visitRepository.findOne({
      where: {
        clientId,
        orgId,
        status: SHIFT_STATUS.RUNNING,
      },
      relations: ['dsp', 'patient'],
      order: { startedAt: 'DESC' },
    });

    return successResponse({
      clientId,
      clientName: clientName || null,
      currentVisit: currentVisit ? this.mapVisitToNote(currentVisit) : null,
    });
  }

  async getCurrentShiftNotes(user: AuthTokenPayload) {
    const orgId = await this.assertFamilyUser(user);
    const userId = this.requireUserId(user);
    const clientId = await this.getAssignedClientId(userId);

    const visit = await this.visitRepository.findOne({
      where: {
        clientId,
        orgId,
        status: SHIFT_STATUS.RUNNING,
      },
      relations: ['dsp', 'patient'],
      order: { startedAt: 'DESC' },
    });

    return successResponse({
      shift: visit ? this.mapVisitToNote(visit) : null,
    });
  }

  async getPreviousShiftNotes(
    user: AuthTokenPayload,
    limit = 10,
    page = 1,
    shiftType: 'current' | 'previous' | 'all' = 'all',
  ) {
    const orgId = await this.assertFamilyUser(user);
    const userId = this.requireUserId(user);
    const clientId = await this.getAssignedClientId(userId);
    const take = Math.min(Math.max(limit, 1), 50);
    const skip = (Math.max(page, 1) - 1) * take;

    const statuses =
      shiftType === 'current'
        ? [SHIFT_STATUS.RUNNING]
        : shiftType === 'previous'
          ? COMPLETED_STATUSES
          : LIST_STATUSES;

    const [visits, total] = await this.visitRepository.findAndCount({
      where: {
        clientId,
        orgId,
        status: In(statuses),
      },
      relations: ['dsp', 'patient'],
      order: { startedAt: 'DESC' },
      take,
      skip,
    });

    return successResponse({
      shifts: visits.map((v) => this.mapVisitToNote(v)),
      total,
      page,
      limit: take,
      totalPages: Math.ceil(total / take),
    });
  }

  async getShiftDetail(user: AuthTokenPayload, visitId: string) {
    const { visit } = await this.assertVisitForClient(user, visitId);
    const userId = this.requireUserId(user);
    const familyFreeformNotes = await this.getFamilyFreeformNotesForVisit(
      visitId,
      userId,
    );
    return successResponse({
      shift: this.mapVisitToDetail(visit, familyFreeformNotes),
    });
  }

  async upsertShiftFreeformNote(
    user: AuthTokenPayload,
    visitId: string,
    dto: UpsertFamilyShiftFreeformNoteDto,
  ) {
    const { orgId, visit } = await this.assertVisitForClient(user, visitId);
    const userId = this.requireUserId(user);
    const content = dto.content.trim();

    if (visit.status !== SHIFT_STATUS.RUNNING) {
      throw new ForbiddenException(
        'Notes can only be submitted while the shift is running',
      );
    }

    const noteScope =
      dto.noteScope === 'CHECKLIST'
        ? FamilyShiftFreeformNoteScope.CHECKLIST
        : dto.shiftCarePlanItemId?.trim()
          ? FamilyShiftFreeformNoteScope.ITEM
          : FamilyShiftFreeformNoteScope.SHIFT;

    const itemId =
      noteScope === FamilyShiftFreeformNoteScope.ITEM
        ? dto.shiftCarePlanItemId?.trim() || null
        : null;

    if (noteScope === FamilyShiftFreeformNoteScope.ITEM && itemId) {
      const item = await this.shiftCarePlanItemRepository.findOne({
        where: { id: itemId, visitId },
      });
      if (!item) {
        throw new NotFoundException('Shift checklist item not found');
      }
    }

    const existing = await this.familyShiftFreeformNoteRepository.findOne({
      where:
        noteScope === FamilyShiftFreeformNoteScope.ITEM && itemId
          ? {
              visitId,
              authorUserId: userId,
              noteScope,
              shiftCarePlanItemId: itemId,
            }
          : {
              visitId,
              authorUserId: userId,
              noteScope,
            },
    });

    const now = new Date();
    if (existing) {
      existing.content = content;
      existing.updatedAt = now;
      await this.familyShiftFreeformNoteRepository.save(existing);
      const saved = await this.familyShiftFreeformNoteRepository.findOne({
        where: { id: existing.id },
        relations: ['shiftCarePlanItem', 'authorUser'],
      });
      return successResponse({
        note: saved ? this.mapFreeformNote(saved) : null,
      });
    }

    const note = this.familyShiftFreeformNoteRepository.create({
      id: randomUUID(),
      orgId,
      visitId,
      noteScope,
      shiftCarePlanItemId: itemId,
      authorUserId: userId,
      content,
      createdAt: now,
      updatedAt: now,
    });
    await this.familyShiftFreeformNoteRepository.save(note);
    const saved = await this.familyShiftFreeformNoteRepository.findOne({
      where: { id: note.id },
      relations: ['shiftCarePlanItem', 'authorUser'],
    });
    return successResponse({
      note: saved ? this.mapFreeformNote(saved) : null,
    });
  }

  async getPortalSettings(user: AuthTokenPayload) {
    const orgId = await this.assertFamilyUser(user);
    const org = await this.organizationRepository.findOne({
      where: { id: orgId },
    });
    return successResponse({
      familyCurrentShiftNotesVisible:
        org?.familyCurrentShiftNotesVisible ?? true,
      familyPreviousShiftNotesVisible:
        org?.familyPreviousShiftNotesVisible ?? true,
    });
  }

  async getClientMonthlyUsage(user: AuthTokenPayload) {
    const orgId = await this.assertFamilyUser(user);
    const userId = this.requireUserId(user);
    const clientId = await this.getAssignedClientId(userId);
    const monthKey = currentMonthKey();

    const patient = await this.patientRepository.findOne({
      where: { id: clientId, orgId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        mileageAllowed: true,
        availableHours: true,
        availableMiles: true,
        monthlyHoursAllocation: true,
      },
    });
    if (!patient) {
      throw new NotFoundException('Client not found');
    }

    const hoursSummary =
      await this.patientHoursService.getRemainingRgHoursSummary(
        clientId,
        orgId,
        monthKey,
      );

    const milesBucketRows = await this.visitRepository.query<
      Array<{ current_balance: string }>
    >(
      `SELECT b.current_balance
       FROM patient_miles_monthly_buckets b
       WHERE b.patient_id = $1
         AND b.org_id = $2
         AND b.month_key = $3
       LIMIT 1`,
      [clientId, orgId, monthKey],
    );
    const milesBucket = milesBucketRows[0];
    const availableMiles = milesBucket
      ? Number(milesBucket.current_balance)
      : Number(patient.availableMiles ?? 0);

    const { start, end } = monthRangeUtc(monthKey);
    const mileageStatuses = [SHIFT_STATUS.RUNNING, ...COMPLETED_STATUSES];
    const mileageRows = await this.visitRepository.query<
      Array<{ total: string | number | null }>
    >(
      `SELECT COALESCE(SUM(v.mileage_amount), 0) AS total
       FROM visits v
       WHERE v.patient_id = $1
         AND v.org_id = $2
         AND v.started_at >= $3
         AND v.started_at < $4
         AND v.mileage_amount > 0
         AND v.deleted_at IS NULL
         AND v.status = ANY($5::varchar[])
         AND (v.mileage_review_status IS NULL OR v.mileage_review_status != 'REJECTED')`,
      [clientId, orgId, start, end, mileageStatuses],
    );

    const usage: FamilyClientMonthlyUsageDto = {
      clientId,
      clientName: combineName({
        names: [patient.firstName ?? '', patient.lastName ?? ''],
      }).trim(),
      month: monthKey,
      availableHours: hoursSummary.rgAllocatedBalance,
      clientTotalAllocatedHours: hoursSummary.clientTotalAllocatedHours,
      hoursUsed: hoursSummary.hoursUsed,
      availableMiles,
      totalMileage: Math.max(0, Number(mileageRows[0]?.total ?? 0)),
      mileageAllowed: Boolean(patient.mileageAllowed),
    };

    return successResponse(usage);
  }

  async getReportedIssues(user: AuthTokenPayload, page: number, limit: number) {
    const orgId = await this.assertFamilyUser(user);
    const userId = this.requireUserId(user);
    const take = Math.min(Math.max(limit, 1), 50);
    const safePage = Math.max(page, 1);
    const skip = (safePage - 1) * take;

    const qb = this.supportTicketRepository
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.dspUser', 'dspUser')
      .leftJoinAndSelect('ticket.patient', 'patient')
      .where('ticket.orgId = :orgId', { orgId })
      .andWhere('ticket.requesterUserId = :userId', { userId })
      .andWhere('ticket.subject LIKE :prefix', { prefix: 'Family note —%' })
      .orderBy('ticket.createdAt', 'DESC');

    const [rows, total] = await qb.skip(skip).take(take).getManyAndCount();

    const issues: FamilyReportedIssueDto[] = rows.map((ticket) => ({
      id: ticket.id,
      dspName: ticket.dspUser
        ? combineName({
            names: [
              ticket.dspUser.firstName ?? '',
              ticket.dspUser.lastName ?? '',
            ],
          }).trim() || null
        : null,
      clientName: ticket.patient
        ? combineName({
            names: [
              ticket.patient.firstName ?? '',
              ticket.patient.lastName ?? '',
            ],
          }).trim() || null
        : null,
      message: ticket.description?.trim() ?? '',
      createdAt: ticket.createdAt.toISOString(),
      status: ticket.status,
    }));

    return successResponse({
      issues,
      total,
      page: safePage,
      limit: take,
      totalPages: Math.ceil(total / take),
    });
  }

  async submitReportNote(user: AuthTokenPayload, dto: FamilyReportNoteDto) {
    const orgId = await this.assertFamilyUser(user);
    const userId = this.requireUserId(user);
    const clientId = await this.getAssignedClientId(userId);

    let visit: Visit | null = null;
    if (dto.visitId) {
      const result = await this.assertVisitForClient(user, dto.visitId);
      visit = result.visit;
      const allowedStatuses: string[] = [
        SHIFT_STATUS.RUNNING,
        SHIFT_STATUS.COMPLETED,
      ];
      if (!allowedStatuses.includes(visit.status)) {
        throw new ForbiddenException(
          'Notes can only be submitted for running or completed shifts',
        );
      }
    } else {
      visit = await this.visitRepository.findOne({
        where: {
          clientId,
          orgId,
          status: SHIFT_STATUS.RUNNING,
        },
        relations: ['dsp', 'patient'],
        order: { startedAt: 'DESC' },
      });
    }

    const now = new Date();
    const dspUserId = visit?.dspId;
    const visitId = visit?.id;
    const clientName = visit
      ? combineName({
          names: [
            visit.patient?.firstName ?? '',
            visit.patient?.lastName ?? '',
          ],
        }).trim()
      : 'Assigned client';

    const subject = `Family note — ${clientName} — ${now.toLocaleString()}`;
    const description = dto.message.trim();

    return this.supportTicketsService.create(user, {
      subject,
      description,
      issueCategory: SupportTicketCategory.GENERAL_SUPPORT,
      priority: SupportTicketPriority.MEDIUM,
      requesterUserId: userId,
      dspUserId: dspUserId ?? undefined,
      patientId: clientId,
      visitId: visitId ?? undefined,
    });
  }
}
