import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { successResponse } from '@common/utils';
import { IsNull, Repository } from 'typeorm';
import {
  CreateClientFileTypeDto,
  ListClientFileTypesQueryDto,
  UpdateClientFileTypeDto,
} from './dto/client-file-type.dto';
import { ClientFileType } from './entities/client-file-type.entity';

function normalizeDateString(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException('Invalid date');
  }
  return date.toISOString().slice(0, 10);
}

function plusOneYear(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class ClientFileTypesService {
  constructor(
    @InjectRepository(ClientFileType)
    private readonly clientFileTypeRepository: Repository<ClientFileType>,
  ) {}

  private normalizeName(name: string): string {
    return name.trim();
  }

  private resolveExpiration(params: {
    effectiveDate: string;
    hasExpirationDate?: boolean;
    expirationDate?: string;
  }): string | null {
    const effectiveDate = normalizeDateString(params.effectiveDate);
    const hasExpirationDate = Boolean(params.hasExpirationDate);
    if (!hasExpirationDate) return null;

    const expirationDate = params.expirationDate
      ? normalizeDateString(params.expirationDate)
      : plusOneYear(effectiveDate);

    if (expirationDate < effectiveDate) {
      throw new BadRequestException(
        'Expiration Date must be on or after Effective Date',
      );
    }

    return expirationDate;
  }

  private async ensureUniqueName(
    orgId: string,
    name: string,
    excludeId?: string,
  ) {
    const query = this.clientFileTypeRepository
      .createQueryBuilder('cft')
      .where('cft.org_id = :orgId', { orgId })
      .andWhere('LOWER(cft.name) = LOWER(:name)', { name })
      .andWhere('cft.deleted_at IS NULL');

    if (excludeId) {
      query.andWhere('cft.id != :excludeId', { excludeId });
    }

    const existing = await query.getOne();
    if (existing) {
      throw new BadRequestException('Client file type already exists');
    }
  }

  async findAll(orgId: string, options: ListClientFileTypesQueryDto = {}) {
    const query = this.clientFileTypeRepository
      .createQueryBuilder('clientFileType')
      .where('clientFileType.org_id = :orgId', { orgId })
      .andWhere('clientFileType.deleted_at IS NULL');

    if (!options.includeInactive) {
      query.andWhere('clientFileType.is_active = :isActive', {
        isActive: true,
      });
    }

    const search = options.search?.trim();
    if (search) {
      query.andWhere('clientFileType.name ILIKE :search', {
        search: `%${search}%`,
      });
    }

    const isPaginated =
      options.page !== undefined ||
      options.limit !== undefined ||
      options.search !== undefined;
    query
      .orderBy('clientFileType.sort_order', 'ASC')
      .addOrderBy(
        isPaginated ? 'clientFileType.name' : 'clientFileType.created_at',
        'ASC',
      );

    if (!isPaginated) {
      const rows = await query.getMany();
      return successResponse(rows, 'Client file types fetched');
    }

    const page = options.page ?? 1;
    const limit = options.limit ?? 10;
    const skip = (page - 1) * limit;
    const [rows, total] = await query.skip(skip).take(limit).getManyAndCount();

    return successResponse(
      {
        rows,
        total,
        page,
        limit,
        hasMore: skip + rows.length < total,
      },
      'Client file types fetched',
    );
  }

  async create(
    orgId: string,
    actorUserId: string,
    dto: CreateClientFileTypeDto,
  ) {
    const name = this.normalizeName(dto.name);
    await this.ensureUniqueName(orgId, name);
    const isRequired = Boolean(dto.isRequired);

    const effectiveDate = normalizeDateString(dto.effectiveDate);
    const expirationDate = this.resolveExpiration({
      effectiveDate,
      hasExpirationDate: dto.hasExpirationDate,
      expirationDate: dto.expirationDate,
    });

    const row = this.clientFileTypeRepository.create({
      orgId,
      name,
      effectiveDate,
      expirationDate,
      isRequired,
      isActive: dto.isActive ?? true,
      sortOrder: 0,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
    const saved = await this.clientFileTypeRepository.save(row);
    return successResponse(saved, 'Client file type created');
  }

  async update(
    id: string,
    orgId: string,
    actorUserId: string,
    dto: UpdateClientFileTypeDto,
  ) {
    const row = await this.clientFileTypeRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!row) {
      throw new NotFoundException('Client file type not found');
    }

    const name =
      dto.name !== undefined ? this.normalizeName(dto.name) : row.name.trim();
    if (
      dto.name !== undefined &&
      name.toLowerCase() !== row.name.toLowerCase()
    ) {
      await this.ensureUniqueName(orgId, name, row.id);
    }

    const effectiveDate = dto.effectiveDate
      ? normalizeDateString(dto.effectiveDate)
      : row.effectiveDate;

    const expirationDate =
      dto.hasExpirationDate !== undefined || dto.expirationDate !== undefined
        ? this.resolveExpiration({
            effectiveDate,
            hasExpirationDate: dto.hasExpirationDate,
            expirationDate: dto.expirationDate,
          })
        : row.expirationDate;

    const isRequired = dto.isRequired ?? row.isRequired;

    row.name = name;
    row.effectiveDate = effectiveDate;
    row.expirationDate = expirationDate;
    row.isRequired = isRequired;
    if (dto.isActive !== undefined) {
      row.isActive = dto.isActive;
    }
    row.updatedBy = actorUserId;

    const saved = await this.clientFileTypeRepository.save(row);
    return successResponse(saved, 'Client file type updated');
  }

  async remove(id: string, orgId: string, actorUserId: string) {
    const row = await this.clientFileTypeRepository.findOne({
      where: { id, orgId, deletedAt: IsNull() },
    });
    if (!row) {
      throw new NotFoundException('Client file type not found');
    }

    row.isActive = false;
    row.deletedBy = actorUserId;
    row.updatedBy = actorUserId;
    await this.clientFileTypeRepository.save(row);
    await this.clientFileTypeRepository.softRemove(row);
    return successResponse({ id }, 'Client file type deleted');
  }
}
