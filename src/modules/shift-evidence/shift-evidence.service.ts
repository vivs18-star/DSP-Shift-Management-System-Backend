import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import {
  ShiftEvidence,
  ShiftEvidenceType,
} from './entities/shift-evidence.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { CreateShiftEvidenceDto } from './dto/create-shift-evidence.dto';
import { BulkUpsertEvidenceDto } from './dto/bulk-upsert-evidence.dto';
import { AuthTokenPayload } from '@common/types';
import { Roles } from '@common/constants';

type ShiftEvidenceListRow = Pick<
  ShiftEvidence,
  | 'id'
  | 'shiftId'
  | 'type'
  | 'content'
  | 'transcriptText'
  | 'fileId'
  | 'linkedItemId'
  | 'createdByUserId'
  | 'createdAt'
> & {
  createdByName: string | null;
};

@Injectable()
export class ShiftEvidenceService {
  constructor(
    @InjectRepository(ShiftEvidence)
    private readonly evidenceRepo: Repository<ShiftEvidence>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
  ) {}

  async create(
    dto: CreateShiftEvidenceDto,
    user: AuthTokenPayload,
  ): Promise<ShiftEvidence> {
    await this.assertCanWriteToShift(dto.shiftId, user);
    this.validateTypeShape(dto);
    await this.evidenceRepo.insert({
      id: dto.id,
      shiftId: dto.shiftId,
      type: dto.type,
      content: dto.content ?? null,
      transcriptText: dto.transcriptText ?? null,
      fileId: dto.fileId ?? null,
      linkedItemId: dto.linkedItemId ?? null,
      createdByUserId: user.id!,
    });
    return this.evidenceRepo.findOneOrFail({ where: { id: dto.id } });
  }

  async bulkUpsert(
    dto: BulkUpsertEvidenceDto,
    user: AuthTokenPayload,
  ): Promise<ShiftEvidence[]> {
    const shiftIds = Array.from(new Set(dto.items.map((i) => i.shiftId)));
    for (const sid of shiftIds) {
      await this.assertCanWriteToShift(sid, user);
    }
    for (const item of dto.items) {
      this.validateTypeShape(item);
    }

    await this.evidenceRepo.upsert(
      dto.items.map((item) => ({
        id: item.id,
        shiftId: item.shiftId,
        type: item.type,
        content: item.content ?? null,
        transcriptText: item.transcriptText ?? null,
        fileId: item.fileId ?? null,
        linkedItemId: item.linkedItemId ?? null,
        createdByUserId: user.id!,
      })),
      ['id'],
    );

    return this.evidenceRepo.find({
      where: { id: In(dto.items.map((i) => i.id)) },
    });
  }

  async listForShift(
    shiftId: string,
    user: AuthTokenPayload,
  ): Promise<ShiftEvidenceListRow[]> {
    await this.assertCanReadShift(shiftId, user);
    const rows = await this.evidenceRepo.find({
      where: { shiftId, deletedAt: IsNull() },
      relations: { createdByUser: true },
      select: {
        id: true,
        shiftId: true,
        type: true,
        content: true,
        transcriptText: true,
        fileId: true,
        linkedItemId: true,
        createdByUserId: true,
        createdAt: true,
        createdByUser: {
          firstName: true,
          lastName: true,
        },
      },
      order: { createdAt: 'ASC' },
    });

    return rows.map((row) => {
      const authorName = [
        row.createdByUser?.firstName,
        row.createdByUser?.lastName,
      ]
        .filter(Boolean)
        .join(' ')
        .trim();

      return {
        id: row.id,
        shiftId: row.shiftId,
        type: row.type,
        content: row.content,
        transcriptText: row.transcriptText,
        fileId: row.fileId,
        linkedItemId: row.linkedItemId,
        createdByUserId: row.createdByUserId,
        createdAt: row.createdAt,
        createdByName: authorName || null,
      };
    });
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

  private validateTypeShape(dto: CreateShiftEvidenceDto) {
    if (
      (dto.type === ShiftEvidenceType.VOICE ||
        dto.type === ShiftEvidenceType.IMAGE) &&
      !dto.fileId
    ) {
      throw new BadRequestException(
        `fileId required for evidence type ${dto.type}.`,
      );
    }
    if (
      (dto.type === ShiftEvidenceType.NOTEPAD ||
        dto.type === ShiftEvidenceType.NOTE) &&
      !(dto.content ?? '').trim()
    ) {
      throw new BadRequestException(
        `Non-empty content required for evidence type ${dto.type}.`,
      );
    }
  }
}
