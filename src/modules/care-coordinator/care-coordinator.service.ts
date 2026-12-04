import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { successResponse } from '@common/utils';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { softRemoveCcpByCoordinatorId } from './care-coordinator-patient.soft-remove';
import { Brackets, In, IsNull, Repository } from 'typeorm';
import { CreateCareCoordinatorDto } from './dto/create-care-coordinator.dto';
import { UpdateCareCoordinatorDto } from './dto/update-care-coordinator.dto';
import { normalizePhone } from '@helper/commonHelper';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { TriggerType } from '@modules/workflow/types';

const CARE_COORDINATOR_FIELD_UPDATE_FIELDS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'type',
  'address',
  'city',
  'zipCode',
  'state',
  'county',
  'assignedClientId',
];

export const CARE_COORDINATOR_PHONE_DUPLICATE_MESSAGE =
  'This phone number is already assigned to another care coordinator';

function normalizeWorkflowCompareValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value;
}

function buildChangedFields(
  previous: Record<string, unknown>,
  current: Record<string, unknown>,
  fields: string[],
): Record<string, { oldValue: unknown; newValue: unknown }> {
  return fields.reduce<
    Record<string, { oldValue: unknown; newValue: unknown }>
  >((acc, field) => {
    const oldValue = normalizeWorkflowCompareValue(previous[field]);
    const newValue = normalizeWorkflowCompareValue(current[field]);
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      acc[field] = { oldValue, newValue };
    }
    return acc;
  }, {});
}

@Injectable()
export class CareCoordinatorService {
  constructor(
    @InjectRepository(CareCoordinator)
    private readonly ccRepo: Repository<CareCoordinator>,
    @InjectRepository(CareCoordinatorPatient)
    private readonly ccpRepo: Repository<CareCoordinatorPatient>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private async assertEmailAvailable(
    orgId: string,
    email: string,
    excludeId?: string,
  ) {
    const qb = this.ccRepo
      .createQueryBuilder('cc')
      .where('cc.orgId = :orgId', { orgId })
      .andWhere('LOWER(cc.email) = LOWER(:email)', { email });
    if (excludeId) {
      qb.andWhere('cc.id != :excludeId', { excludeId });
    }
    const existing = await qb.getOne();
    if (existing) {
      throw new ConflictException(
        'A care coordinator with this email already exists',
      );
    }
  }

  private async assertCareCoordinatorPhoneAvailable(
    orgId: string,
    phone: string,
    excludeId?: string,
  ) {
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      return;
    }

    const qb = this.ccRepo
      .createQueryBuilder('cc')
      .where('cc.orgId = :orgId', { orgId })
      .andWhere('cc.deletedAt IS NULL')
      .andWhere(
        "REGEXP_REPLACE(cc.phone, '[^0-9]', '', 'g') = :normalizedPhone",
        { normalizedPhone },
      );

    if (excludeId) {
      qb.andWhere('cc.id != :excludeId', { excludeId });
    }

    const existing = await qb.getOne();
    if (existing) {
      throw new ConflictException(CARE_COORDINATOR_PHONE_DUPLICATE_MESSAGE);
    }
  }

  async checkCareCoordinatorPhoneAvailable(
    phone: string,
    user: AuthTokenPayload,
    excludeId?: string,
  ) {
    const { org_id } = user;
    if (!org_id) throw new NotFoundException('Organization not found');

    try {
      await this.assertCareCoordinatorPhoneAvailable(org_id, phone, excludeId);
      return successResponse(
        { available: true },
        'Phone number is available for care coordinator assignment',
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        return successResponse(
          { available: false },
          CARE_COORDINATOR_PHONE_DUPLICATE_MESSAGE,
        );
      }
      throw error;
    }
  }

  async assertExistsForOrg(id: string, orgId: string | undefined) {
    if (!orgId) throw new NotFoundException('Organization not found');
    const found = await this.ccRepo.findOne({ where: { id, orgId } });
    if (!found) {
      throw new NotFoundException('Care coordinator not found');
    }
  }

  private async syncPatients(
    careCoordinatorId: string,
    orgId: string,
    clientIds: string[] | undefined,
  ) {
    await softRemoveCcpByCoordinatorId(this.ccpRepo, careCoordinatorId, null);

    if (!clientIds?.length) return;

    const patients = await this.patientRepo.find({
      where: { id: In(clientIds), orgId },
    });
    if (patients.length !== clientIds.length) {
      throw new NotFoundException(
        'One or more clients were not found in this organization',
      );
    }

    const rows = clientIds.map((patientId) =>
      this.ccpRepo.create({ careCoordinatorId, patientId }),
    );
    await this.ccpRepo.save(rows);
  }

  private async getAssignedClientIds(careCoordinatorId: string) {
    const links = await this.ccpRepo.find({
      where: { careCoordinatorId, deletedAt: IsNull() },
    });
    return links.map((link) => link.patientId).sort();
  }

  async create(dto: CreateCareCoordinatorDto, user: AuthTokenPayload) {
    const { org_id, id: actorId } = user;
    if (!org_id) throw new NotFoundException('Organization not found');

    await this.assertEmailAvailable(org_id, dto.email);
    await this.assertCareCoordinatorPhoneAvailable(org_id, dto.phone);

    const entity = this.ccRepo.create({
      orgId: org_id,
      firstName: dto.firstName.trim(),
      lastName: dto.lastName.trim(),
      email: dto.email.trim(),
      phone: dto.phone.trim(),
      type: dto.type,
      address: dto.address.trim(),
      city: dto.city.trim(),
      zipCode: dto.zipCode.trim(),
      state: dto.state.trim(),
      county: dto.county?.trim() || null,
      userId: dto.userId ?? null,
      createdBy: actorId ?? null,
      updatedBy: actorId ?? null,
    });

    const saved = await this.ccRepo.save(entity);
    await this.syncPatients(saved.id, org_id, dto.clientIds);

    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        org_id,
        'CARE_COORDINATOR',
        TriggerType.CREATION,
        saved as unknown as Record<string, unknown>,
      ),
    );

    return successResponse({ id: saved.id }, 'Care coordinator created');
  }

  async findAll(
    user: AuthTokenPayload,
    params: CommonPaginationOptionType & { type?: string },
  ) {
    const { org_id } = user;
    if (!org_id) throw new NotFoundException('Organization not found');

    const page = Number(params.page) || 1;
    const limit = Number(params.limit) || 10;
    const skip = (page - 1) * limit;
    const { search, sortColumn, sortOrder, type } = params;

    const qb = this.ccRepo
      .createQueryBuilder('cc')
      .where('cc.orgId = :orgId', { orgId: org_id });

    if (type && String(type).trim() !== '' && String(type) !== 'all') {
      qb.andWhere('cc.type = :type', { type: String(type).toUpperCase() });
    }

    if (search) {
      qb.andWhere(
        new Brackets((b) => {
          b.where("CONCAT(cc.firstName, ' ', cc.lastName) ILIKE :search", {
            search: `%${search}%`,
          }).orWhere('cc.email ILIKE :search', { search: `%${search}%` });
        }),
      );
    }

    const orderDir =
      String(sortOrder || '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    const col = sortColumn || '';

    if (col === 'email') {
      qb.orderBy('cc.email', orderDir);
    } else if (col === 'type') {
      qb.orderBy('cc.type', orderDir);
    } else if (col === 'name' || col === 'firstName') {
      qb.orderBy('cc.firstName', orderDir).addOrderBy('cc.lastName', orderDir);
    } else {
      qb.orderBy('cc.createdAt', 'DESC');
    }

    const [rows, total] = await qb.skip(skip).take(limit).getManyAndCount();

    const ids = rows.map((r) => r.id);
    const countMap: Record<string, number> = {};
    const clientIdsByCc: Record<string, string[]> = {};
    if (ids.length) {
      const links = await this.ccpRepo.find({
        where: { careCoordinatorId: In(ids) },
        select: { careCoordinatorId: true, patientId: true },
      });
      for (const l of links) {
        const cid = l.careCoordinatorId;
        countMap[cid] = (countMap[cid] ?? 0) + 1;
        const arr = clientIdsByCc[cid] ?? [];
        arr.push(l.patientId);
        clientIdsByCc[cid] = arr;
      }
    }

    const mapped = rows.map((r) => ({
      id: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      email: r.email,
      phone: r.phone,
      type: r.type,
      address: r.address,
      city: r.city,
      zipCode: r.zipCode,
      state: r.state,
      county: r.county,
      clientCount: countMap[r.id] ?? 0,
      clientIds: clientIdsByCc[r.id] ?? [],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));

    return successResponse({
      rows: mapped,
      total,
      page,
      limit,
      hasMore: skip + mapped.length < total,
    });
  }

  async findOne(id: string, orgId: string | undefined) {
    if (!orgId) throw new NotFoundException('Organization not found');

    const cc = await this.ccRepo.findOne({
      where: { id, orgId },
      relations: ['patientLinks'],
    });
    if (!cc) {
      throw new NotFoundException('Care coordinator not found');
    }

    const clientIds =
      cc.patientLinks
        ?.filter((l) => l.deletedAt == null)
        .map((l) => l.patientId) ?? [];
    const { patientLinks: _patientLinks, ...rest } = cc;

    return {
      ...rest,
      clientIds,
    };
  }

  async update(
    id: string,
    dto: UpdateCareCoordinatorDto,
    user: AuthTokenPayload,
  ) {
    const { org_id, id: actorId } = user;
    if (!org_id) throw new NotFoundException('Organization not found');

    const existing = await this.ccRepo.findOne({
      where: { id, orgId: org_id },
    });
    if (!existing) {
      throw new NotFoundException('Care coordinator not found');
    }

    const { clientIds, ...rest } = dto;
    const previousRecord = {
      ...(existing as unknown as Record<string, unknown>),
      assignedClientId: await this.getAssignedClientIds(id),
    };

    if (rest.email !== undefined) {
      if (rest.email.trim().toLowerCase() !== existing.email.toLowerCase()) {
        await this.assertEmailAvailable(org_id, rest.email, id);
      }
      existing.email = rest.email.trim();
    }
    if (rest.firstName !== undefined)
      existing.firstName = rest.firstName.trim();
    if (rest.lastName !== undefined) existing.lastName = rest.lastName.trim();
    if (rest.phone !== undefined) {
      await this.assertCareCoordinatorPhoneAvailable(org_id, rest.phone, id);
      existing.phone = rest.phone.trim();
    }
    if (rest.type !== undefined) existing.type = rest.type;
    if (rest.address !== undefined) existing.address = rest.address.trim();
    if (rest.city !== undefined) existing.city = rest.city.trim();
    if (rest.zipCode !== undefined) existing.zipCode = rest.zipCode.trim();
    if (rest.state !== undefined) existing.state = rest.state.trim();
    if (rest.county !== undefined)
      existing.county = rest.county?.trim() || null;
    if (rest.userId !== undefined) existing.userId = rest.userId ?? null;
    existing.updatedBy = actorId ?? null;

    await this.ccRepo.save(existing);

    if (clientIds !== undefined) {
      await this.syncPatients(id, org_id, clientIds);
    }
    const currentRecord = {
      ...(existing as unknown as Record<string, unknown>),
      assignedClientId: await this.getAssignedClientIds(id),
    };
    const changedFields = buildChangedFields(
      previousRecord,
      currentRecord,
      CARE_COORDINATOR_FIELD_UPDATE_FIELDS,
    );

    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        org_id,
        'CARE_COORDINATOR',
        TriggerType.UPDATE,
        existing as unknown as Record<string, unknown>,
      ),
    );
    if (Object.keys(changedFields).length > 0) {
      this.eventEmitter.emit(
        'entity.lifecycle',
        new EntityLifecycleEvent(
          org_id,
          'CARE_COORDINATOR',
          TriggerType.FIELD_UPDATE,
          currentRecord,
          {
            previousRecord,
            changedFields,
          },
        ),
      );
    }

    return successResponse({ id }, 'Care coordinator updated');
  }

  async softRemove(id: string, user: AuthTokenPayload) {
    const { org_id } = user;
    if (!org_id) throw new NotFoundException('Organization not found');

    const existing = await this.ccRepo.findOne({
      where: { id, orgId: org_id },
    });
    if (!existing) {
      throw new NotFoundException('Care coordinator not found');
    }

    await softRemoveCcpByCoordinatorId(this.ccpRepo, id, user.id);
    await this.ccRepo.softDelete(id);

    this.eventEmitter.emit(
      'entity.lifecycle',
      new EntityLifecycleEvent(
        org_id,
        'CARE_COORDINATOR',
        TriggerType.DELETION,
        existing as unknown as Record<string, unknown>,
      ),
    );

    return successResponse({ id }, 'Care coordinator removed');
  }
}
