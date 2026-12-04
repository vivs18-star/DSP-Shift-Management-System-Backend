import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { Visit } from '@modules/visit/entities/visit.entity';
import { CreateShiftMedicalProfessionalVisitDto } from './dto/create-shift-medical-professional-visit.dto';
import { BulkUpsertShiftMedicalProfessionalVisitDto } from './dto/bulk-upsert-shift-medical-professional-visit.dto';
import {
  MedicalProfessionalType,
  ShiftMedicalProfessionalVisit,
} from './entities/shift-medical-professional-visit.entity';
import {
  formatMedicalProfessionalVisitSummary,
  mergeMedicalVisitSummariesIntoNotes,
} from './medical-professional-visit.formatter';

export type ShiftMedicalProfessionalVisitListItem = {
  id: string;
  visitId: string;
  professionalType: MedicalProfessionalType;
  otherProfessionalType: string | null;
  visitedAt: Date;
  reason: string;
  createdByUserId: string;
  clientUpdatedAt: Date;
  createdAt: Date;
};

@Injectable()
export class ShiftMedicalProfessionalVisitService {
  constructor(
    @InjectRepository(ShiftMedicalProfessionalVisit)
    private readonly visitRowRepo: Repository<ShiftMedicalProfessionalVisit>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
  ) {}

  async create(
    dto: CreateShiftMedicalProfessionalVisitDto,
    user: AuthTokenPayload,
  ): Promise<ShiftMedicalProfessionalVisitListItem> {
    const visit = await this.assertCanWriteToShift(dto.visitId, user);
    this.validatePayload(dto);

    const clientUpdatedAt = dto.clientUpdatedAt
      ? new Date(dto.clientUpdatedAt)
      : new Date();

    await this.visitRowRepo.insert({
      id: dto.id,
      orgId: visit.orgId,
      visitId: dto.visitId,
      professionalType: dto.professionalType,
      otherProfessionalType: this.resolveOtherType(dto),
      visitedAt: new Date(dto.visitedAt),
      reason: dto.reason.trim(),
      createdByUserId: user.id!,
      clientUpdatedAt,
    });

    return this.findListItemOrFail(dto.id);
  }

  async bulkUpsert(
    dto: BulkUpsertShiftMedicalProfessionalVisitDto,
    user: AuthTokenPayload,
  ): Promise<ShiftMedicalProfessionalVisitListItem[]> {
    const visitIds = Array.from(new Set(dto.items.map((item) => item.visitId)));
    const visitsById = new Map<string, Visit>();
    for (const visitId of visitIds) {
      const visit = await this.assertCanWriteToShift(visitId, user);
      visitsById.set(visitId, visit);
    }

    for (const item of dto.items) {
      this.validatePayload(item);
    }

    for (const item of dto.items) {
      const visit = visitsById.get(item.visitId)!;
      const incomingClientTs = item.clientUpdatedAt
        ? new Date(item.clientUpdatedAt)
        : new Date();

      const existing = await this.visitRowRepo.findOne({
        where: { id: item.id, deletedAt: IsNull() },
      });

      if (
        existing &&
        incomingClientTs.getTime() <= existing.clientUpdatedAt.getTime()
      ) {
        continue;
      }

      await this.visitRowRepo.upsert(
        {
          id: item.id,
          orgId: visit.orgId,
          visitId: item.visitId,
          professionalType: item.professionalType,
          otherProfessionalType: this.resolveOtherType(item),
          visitedAt: new Date(item.visitedAt),
          reason: item.reason.trim(),
          createdByUserId: existing?.createdByUserId ?? user.id!,
          clientUpdatedAt: incomingClientTs,
        },
        ['id'],
      );
    }

    return this.visitRowRepo.find({
      where: { id: In(dto.items.map((item) => item.id)), deletedAt: IsNull() },
      select: {
        id: true,
        visitId: true,
        professionalType: true,
        otherProfessionalType: true,
        visitedAt: true,
        reason: true,
        createdByUserId: true,
        clientUpdatedAt: true,
        createdAt: true,
      },
      order: { visitedAt: 'DESC' },
    });
  }

  async listForShift(
    shiftId: string,
    user: AuthTokenPayload,
  ): Promise<ShiftMedicalProfessionalVisitListItem[]> {
    await this.assertCanReadShift(shiftId, user);
    return this.visitRowRepo.find({
      where: { visitId: shiftId, deletedAt: IsNull() },
      select: {
        id: true,
        visitId: true,
        professionalType: true,
        otherProfessionalType: true,
        visitedAt: true,
        reason: true,
        createdByUserId: true,
        clientUpdatedAt: true,
        createdAt: true,
      },
      order: { visitedAt: 'DESC' },
    });
  }

  async formatSummariesForVisit(visitId: string): Promise<string[]> {
    const rows = await this.visitRowRepo.find({
      where: { visitId, deletedAt: IsNull() },
      select: {
        professionalType: true,
        otherProfessionalType: true,
        visitedAt: true,
        reason: true,
      },
      order: { visitedAt: 'ASC' },
    });
    return rows.map((row) => formatMedicalProfessionalVisitSummary(row));
  }

  async mergeSummariesIntoNotes(
    visitId: string,
    notes: string,
  ): Promise<string> {
    const summaries = await this.formatSummariesForVisit(visitId);
    return mergeMedicalVisitSummariesIntoNotes(notes, summaries);
  }

  private async findListItemOrFail(
    id: string,
  ): Promise<ShiftMedicalProfessionalVisitListItem> {
    const row = await this.visitRowRepo.findOneOrFail({
      where: { id, deletedAt: IsNull() },
      select: {
        id: true,
        visitId: true,
        professionalType: true,
        otherProfessionalType: true,
        visitedAt: true,
        reason: true,
        createdByUserId: true,
        clientUpdatedAt: true,
        createdAt: true,
      },
    });
    return row;
  }

  private validatePayload(dto: CreateShiftMedicalProfessionalVisitDto): void {
    if (!dto.reason?.trim()) {
      throw new BadRequestException('Reason is required.');
    }
    if (
      dto.professionalType === MedicalProfessionalType.OTHER &&
      !dto.otherProfessionalType?.trim()
    ) {
      throw new BadRequestException(
        'Other professional type is required when type is Other.',
      );
    }
  }

  private resolveOtherType(
    dto: CreateShiftMedicalProfessionalVisitDto,
  ): string | null {
    if (dto.professionalType !== MedicalProfessionalType.OTHER) {
      return null;
    }
    return dto.otherProfessionalType?.trim() || null;
  }

  private async assertCanWriteToShift(
    shiftId: string,
    user: AuthTokenPayload,
  ): Promise<Visit> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }
    const visit = await this.visitRepo.findOne({
      where: { id: shiftId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }
    return visit;
  }

  private async assertCanReadShift(
    shiftId: string,
    user: AuthTokenPayload,
  ): Promise<Visit> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }
    const visit = await this.visitRepo.findOne({
      where: { id: shiftId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      if (!visit.careSessionId) {
        throw new ForbiddenException('Not your shift.');
      }
      const peerVisit = await this.visitRepo.findOne({
        where: { careSessionId: visit.careSessionId, dspId: user.id },
      });
      if (!peerVisit) {
        throw new ForbiddenException('Not your shift.');
      }
    }
    return visit;
  }
}
