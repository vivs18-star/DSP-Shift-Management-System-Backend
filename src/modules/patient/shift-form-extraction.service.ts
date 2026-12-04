import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { successResponse } from '@common/utils';
import type { AuthTokenPayload } from '@common/types';
import { ShiftSummaryClient } from '@modules/ai-assist/shift-summary.client';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import { Organization } from '@modules/organization/entities/organization.entity';
import { ShiftCarePlanService } from '@modules/shift-care-plan/shift-care-plan.service';
import { VisitService } from '@modules/visit/visit.service';
import moment from 'moment-timezone';
import { IsNull, Repository } from 'typeorm';
import { SHIFT_STATUS } from '@common/constants';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { CreateVisitFromShiftFormDto } from './dto/create-visit-from-shift-form.dto';
import { ExtractShiftFormDto } from './dto/extract-shift-form.dto';
import { Patient } from './entities/patient.entity';
import { buildShiftFormDefinition } from './shift-form-definition.builder';
import {
  mapShiftFormExtractionToVisit,
  normalizeDateString,
  validateIntervalFieldFormats,
  validatePauseIntervalsWithinShift,
} from './shift-form-visit.mapper';

@Injectable()
export class ShiftFormExtractionService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    private readonly filesService: FilesService,
    private readonly shiftSummaryClient: ShiftSummaryClient,
    private readonly shiftCarePlanService: ShiftCarePlanService,
    @Inject(forwardRef(() => VisitService))
    private readonly visitService: VisitService,
  ) {}

  async extractForDsp(
    dspId: string,
    dto: ExtractShiftFormDto,
    file: Express.Multer.File | undefined,
    user: AuthTokenPayload,
  ) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }
    if (!file) {
      throw new BadRequestException('A PDF file is required.');
    }

    await this.filesService.assertCanAttachRelatedEntity(
      user,
      FileRelatedEntityType.DSP,
      dspId,
    );

    const patient = await this.loadAssignedClient(dspId, dto.clientId, orgId);

    const definition = buildShiftFormDefinition({
      dspId,
      clientId: dto.clientId,
      carePlanLabels: patient.carePlanLabels,
      timezone: dto.timezone,
    });

    const pdfBuffer = file.buffer?.length
      ? file.buffer
      : await this.readUploadedPdf(file);

    const { data } = await this.shiftSummaryClient.extractShiftForm(
      pdfBuffer,
      file.originalname || 'shift-form.pdf',
      definition,
      {
        orgId,
        userId: user.id,
      },
    );

    return successResponse(
      {
        dspId,
        clientId: dto.clientId,
        definitionHash: definition.definition_hash,
        extraction: data,
      },
      'Shift form extracted.',
    );
  }

  async createVisitFromExtraction(
    dspId: string,
    dto: CreateVisitFromShiftFormDto,
    user: AuthTokenPayload,
  ) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    await this.filesService.assertCanAttachRelatedEntity(
      user,
      FileRelatedEntityType.DSP,
      dspId,
    );

    const patient = await this.loadAssignedClient(dspId, dto.clientId, orgId);
    const organization = await this.organizationRepository.findOne({
      where: { id: orgId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    if (dto.extraction.client_id !== dto.clientId) {
      throw new BadRequestException(
        'Extraction client_id does not match the selected client.',
      );
    }
    if (dto.extraction.dsp_id !== dspId) {
      throw new BadRequestException(
        'Extraction dsp_id does not match the route DSP.',
      );
    }

    const timezone = await this.resolveTimezone(dto.timezone, user.id);

    const mapped = mapShiftFormExtractionToVisit({
      dspId,
      clientId: dto.clientId,
      orgName: organization.name,
      extraction: dto.extraction,
      carePlanLabels: patient.carePlanLabels,
      timezone,
      serviceType: dto.serviceType,
      overrides: dto.overrides,
    });

    const reviewRequired =
      dto.extraction.summary?.review_required ||
      mapped.missingRequired.length > 0 ||
      mapped.reviewWarnings.length > 0;

    if (reviewRequired && !dto.confirmReviewRequired) {
      throw new BadRequestException({
        message:
          'Extraction requires admin review before creating the visit.',
        reviewRequired: true,
        missingRequired: mapped.missingRequired,
        warnings: mapped.reviewWarnings,
      });
    }

    if (mapped.missingRequired.length > 0) {
      throw new BadRequestException(
        `Missing required fields: ${mapped.missingRequired.join(', ')}`,
      );
    }

    const dateStr = normalizeDateString(
      dto.extraction.fields?.find((field) => field.key === 'date')?.value,
    );
    const startedAt = mapped.visitData.startedAt;
    const endedAt = mapped.visitData.endedAt;
    if (dateStr && startedAt && endedAt) {
      const intervalMap = new Map(
        (dto.extraction.fields ?? []).map((field) => [field.key, field]),
      );
      const formatErrors = validateIntervalFieldFormats(intervalMap);
      const intervalErrors = validatePauseIntervalsWithinShift({
        dateStr,
        timezone,
        startedAt,
        endedAt,
        map: intervalMap,
      });
      const intervalMessages = [
        formatErrors.lunch,
        formatErrors.break,
        intervalErrors.lunch,
        intervalErrors.break,
      ].filter(Boolean);
      if (intervalMessages.length > 0) {
        throw new BadRequestException(String(intervalMessages[0]));
      }

      this.assertShiftEndAfterStart(timezone, startedAt, endedAt);
      await this.assertNoDuplicateClientShift(
        dto.clientId,
        orgId,
        dateStr,
        timezone,
        startedAt,
        endedAt,
      );
      await this.assertNoOverlappingClientShift(
        dto.clientId,
        orgId,
        dateStr,
        timezone,
        startedAt,
        endedAt,
      );
    }

    const visitResult = await this.visitService.createVisit(
      mapped.visitData,
      [],
    );
    const visitId = (visitResult as { data?: { id?: string } })?.data?.id;
    if (!visitId) {
      throw new BadRequestException(
        'Visit was created but no visit id returned.',
      );
    }

    mapped.snapshot.visitId = visitId;
    mapped.snapshot.items = mapped.snapshot.items.map((item) => ({
      ...item,
      visitId,
    }));

    await this.shiftCarePlanService.bulkUpsertSnapshot(mapped.snapshot, user);

    return successResponse(
      {
        visitId,
        dspId,
        clientId: dto.clientId,
        reviewRequired,
        warnings: mapped.reviewWarnings,
      },
      'Shift visit created from extracted form.',
    );
  }

  private assertShiftEndAfterStart(
    timezone: string,
    startedAt: Date,
    endedAt: Date,
  ): void {
    const startMin =
      moment.tz(startedAt, timezone).hours() * 60 +
      moment.tz(startedAt, timezone).minutes();
    const endMin =
      moment.tz(endedAt, timezone).hours() * 60 +
      moment.tz(endedAt, timezone).minutes();

    if (endMin <= startMin) {
      throw new BadRequestException(
        'End time must be after start time on the same date.',
      );
    }
  }

  private async assertNoDuplicateClientShift(
    clientId: string,
    orgId: string,
    dateStr: string,
    timezone: string,
    startedAt: Date,
    endedAt: Date,
  ): Promise<void> {
    const visits = await this.loadClientShiftsForServiceDate(
      clientId,
      orgId,
      dateStr,
      timezone,
    );

    const newStartMin =
      moment.tz(startedAt, timezone).hours() * 60 +
      moment.tz(startedAt, timezone).minutes();
    const newEndMin =
      moment.tz(endedAt, timezone).hours() * 60 +
      moment.tz(endedAt, timezone).minutes();

    for (const visit of visits) {
      if (!visit.startedAt || !visit.endedAt) continue;

      const existingStartMin =
        moment.tz(visit.startedAt, timezone).hours() * 60 +
        moment.tz(visit.startedAt, timezone).minutes();
      const existingEndMin =
        moment.tz(visit.endedAt, timezone).hours() * 60 +
        moment.tz(visit.endedAt, timezone).minutes();

      if (
        existingStartMin === newStartMin &&
        existingEndMin === newEndMin
      ) {
        throw new BadRequestException(
          'A shift with the same date and times already exists for this client.',
        );
      }
    }
  }

  private async loadClientShiftsForServiceDate(
    clientId: string,
    orgId: string,
    dateStr: string,
    timezone: string,
  ): Promise<Visit[]> {
    const dayStart = moment.tz(dateStr, 'YYYY-MM-DD', timezone).startOf('day');
    const dayEnd = dayStart.clone().add(1, 'day');

    const visits = await this.visitRepository
      .createQueryBuilder('visit')
      .select(['visit.id', 'visit.startedAt', 'visit.endedAt', 'visit.dateOfService'])
      .where('visit.orgId = :orgId', { orgId })
      .andWhere('visit.clientId = :clientId', { clientId })
      .andWhere('visit.deletedAt IS NULL')
      .andWhere('visit.status != :cancelledStatus', {
        cancelledStatus: SHIFT_STATUS.CANCELLED,
      })
      .andWhere('visit.startedAt IS NOT NULL')
      .andWhere('visit.endedAt IS NOT NULL')
      .andWhere('visit.startedAt >= :dayStart', { dayStart: dayStart.toDate() })
      .andWhere('visit.startedAt < :dayEnd', { dayEnd: dayEnd.toDate() })
      .getMany();

    return visits.filter((visit) => {
      if (!visit.startedAt) return false;
      const visitServiceDate = visit.dateOfService
        ? moment(visit.dateOfService).format('YYYY-MM-DD')
        : moment.tz(visit.startedAt, timezone).format('YYYY-MM-DD');
      return visitServiceDate === dateStr;
    });
  }

  private async assertNoOverlappingClientShift(
    clientId: string,
    orgId: string,
    dateStr: string,
    timezone: string,
    startedAt: Date,
    endedAt: Date,
  ): Promise<void> {
    const visits = await this.loadClientShiftsForServiceDate(
      clientId,
      orgId,
      dateStr,
      timezone,
    );

    const newStartMin =
      moment.tz(startedAt, timezone).hours() * 60 +
      moment.tz(startedAt, timezone).minutes();
    const newEndMin =
      moment.tz(endedAt, timezone).hours() * 60 +
      moment.tz(endedAt, timezone).minutes();

    if (newEndMin <= newStartMin) {
      return;
    }

    for (const visit of visits) {
      if (!visit.startedAt || !visit.endedAt) continue;

      const existingStartMin =
        moment.tz(visit.startedAt, timezone).hours() * 60 +
        moment.tz(visit.startedAt, timezone).minutes();
      const existingEndMin =
        moment.tz(visit.endedAt, timezone).hours() * 60 +
        moment.tz(visit.endedAt, timezone).minutes();

      if (newStartMin < existingEndMin && newEndMin > existingStartMin) {
        throw new BadRequestException(
          'This shift overlaps with an existing shift for this client on the same date. Adjust the start or end time.',
        );
      }
    }
  }

  private async resolveTimezone(
    dtoTimezone: string | undefined,
    userId?: string,
  ): Promise<string> {
    const candidates: string[] = [];
    if (dtoTimezone?.trim()) {
      candidates.push(dtoTimezone.trim());
    }
    if (userId) {
      const actor = await this.userRepository.findOne({
        where: { id: userId },
        select: ['preferredTimezone'],
      });
      if (actor?.preferredTimezone?.trim()) {
        candidates.push(actor.preferredTimezone.trim());
      }
    }
    for (const candidate of candidates) {
      if (moment.tz.zone(candidate)) {
        return candidate;
      }
    }
    return 'UTC';
  }

  private async loadAssignedClient(
    dspId: string,
    clientId: string,
    orgId: string,
  ): Promise<Patient> {
    const patient = await this.patientRepository.findOne({
      where: {
        id: clientId,
        orgId,
        deletedAt: IsNull(),
      },
      relations: { caregiverPatients: true },
    });
    if (!patient) {
      throw new NotFoundException('Client not found.');
    }

    const isAssigned = (patient.caregiverPatients ?? []).some(
      (assignment) => !assignment.deletedAt && assignment.userId === dspId,
    );
    if (!isAssigned) {
      throw new BadRequestException(
        'The selected DSP is not assigned to this client.',
      );
    }

    return patient;
  }

  private async readUploadedPdf(file: Express.Multer.File): Promise<Buffer> {
    if (file.path) {
      const fs = await import('fs/promises');
      return fs.readFile(file.path);
    }
    throw new BadRequestException('Could not read uploaded PDF.');
  }
}
