import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  FindOptionsWhere,
  ILike,
  In,
  IsNull,
  Raw,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import * as crypto from 'crypto';
import { Organization } from '@modules/organization/entities/organization.entity';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import { User } from '@modules/user/entities/user.entity';
import {
  DspApplication,
  DspApplicationStatus,
} from './entities/dsp-application.entity';
import { DspApplicationSelection } from './entities/dsp-application-selection.entity';
import { SubmitApplicationDto } from './dto/submit-application.dto';
import { ApplicationQueryDto } from './dto/application-query.dto';
import { normalizeCareAvailability } from '@modules/care-availability/care-availability.rules';
import { CARE_AVAILABILITY_CATEGORIES } from '@modules/care-availability/care-availability.constants';

@Injectable()
export class DspApplicationService {
  constructor(
    @InjectRepository(Organization)
    private readonly orgRepository: Repository<Organization>,
    @InjectRepository(DspApplication)
    private readonly applicationRepository: Repository<DspApplication>,
    @InjectRepository(DspApplicationSelection)
    private readonly selectionRepository: Repository<DspApplicationSelection>,
    @InjectRepository(SystemConfig)
    private readonly systemConfigRepository: Repository<SystemConfig>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  // ─── Public link helpers ───────────────────────────────────────

  async resolveToken(token: string): Promise<Organization> {
    const org = await this.orgRepository.findOne({
      where: { dspApplicationToken: token, dspApplicationEnabled: true },
    });
    if (!org) {
      throw new NotFoundException('Application form is not available');
    }
    return org;
  }

  async getFormContext(token: string) {
    const org = await this.resolveToken(token);
    const configs = await this.systemConfigRepository.find({
      where: { orgId: org.id, category: In([...CARE_AVAILABILITY_CATEGORIES]) },
      withDeleted: false,
      order: { sortOrder: 'ASC', label: 'ASC' },
    });
    return {
      orgName: org.name,
      options: configs.map((c) => ({
        id: c.id,
        category: c.category,
        label: c.label,
      })),
    };
  }

  async submitApplication(
    token: string,
    dto: SubmitApplicationDto,
    submitterIp: string | null,
  ) {
    if (dto.website) {
      throw new BadRequestException('Invalid submission');
    }

    const org = await this.resolveToken(token);

    const requestedIds = [
      ...new Set(dto.selections.map((s) => s.systemConfigId)),
    ];
    const configs = requestedIds.length
      ? await this.systemConfigRepository.find({
          where: { id: In(requestedIds), orgId: org.id },
          withDeleted: true,
        })
      : [];

    const normalized = normalizeCareAvailability({
      orgId: org.id,
      oisCertification: dto.oisCertification,
      aboutMe: dto.aboutMe ?? null,
      existingConfigIds: [],
      configs: configs.map((c) => ({
        id: c.id,
        orgId: c.orgId,
        category: c.category,
        label: c.label,
        deletedAt: c.deletedAt,
      })),
      selections: dto.selections,
    });
    if (!normalized.ok) {
      throw new BadRequestException(normalized.message);
    }

    const now = new Date();
    const application = this.applicationRepository.create({
      orgId: org.id,
      firstName: dto.firstName.trim(),
      lastName: dto.lastName.trim(),
      email: dto.email.trim().toLowerCase(),
      phone: dto.phone.trim(),
      addressLine1: dto.addressLine1?.trim() || null,
      city: dto.city?.trim() || null,
      state: dto.state?.trim() || null,
      zip: dto.zip?.trim() || null,
      county: dto.county?.trim() || null,
      emergencyShiftCoverage: dto.emergencyShiftCoverage,
      ableToTransport: dto.ableToTransport,
      hasOwnVehicle: dto.hasOwnVehicle,
      medicationManagement: dto.medicationManagement,
      medicalEquipment: dto.medicalEquipment,
      pbspSupport: dto.pbspSupport,
      oisCertification: dto.oisCertification,
      aboutMe: normalized.aboutMe,
      otherNurseSkills: dto.otherNurseSkills?.trim() || null,
      otherUnwillingTasks: dto.otherUnwillingTasks?.trim() || null,
      signatureName: dto.signatureName.trim(),
      signedAt: now,
      submittedAt: now,
      submitterIp,
      status: DspApplicationStatus.NEW,
    });

    const saved = await this.applicationRepository.save(application);

    if (normalized.selections.length > 0) {
      await this.selectionRepository.insert(
        normalized.selections.map((s) => ({
          applicationId: saved.id,
          systemConfigId: s.systemConfigId,
          weekday: s.weekday,
          explanation: s.explanation,
        })),
      );
    }

    return { id: saved.id };
  }

  // ─── Admin: link management ────────────────────────────────────

  async getLinkInfo(orgId: string) {
    const org = await this.orgRepository.findOneBy({ id: orgId });
    if (!org) throw new NotFoundException('Organization not found');
    return {
      token: org.dspApplicationToken,
      enabled: org.dspApplicationEnabled,
    };
  }

  async regenerateLink(orgId: string) {
    const org = await this.orgRepository.findOneBy({ id: orgId });
    if (!org) throw new NotFoundException('Organization not found');

    const token = crypto.randomBytes(32).toString('base64url');
    org.dspApplicationToken = token;
    org.dspApplicationEnabled = true;
    await this.orgRepository.save(org);
    return { token, enabled: true };
  }

  async toggleLink(orgId: string, enabled: boolean) {
    const org = await this.orgRepository.findOneBy({ id: orgId });
    if (!org) throw new NotFoundException('Organization not found');
    org.dspApplicationEnabled = enabled;
    await this.orgRepository.save(org);
    return { token: org.dspApplicationToken, enabled };
  }

  // ─── Admin: list + count ───────────────────────────────────────

  async countNew(orgId: string): Promise<number> {
    return this.applicationRepository.count({
      where: { orgId, status: DspApplicationStatus.NEW },
    });
  }

  async list(orgId: string, query: ApplicationQueryDto) {
    const page = Number.isFinite(query.page) ? Math.max(query.page ?? 1, 1) : 1;
    const limit = Math.min(
      Number.isFinite(query.limit) ? (query.limit ?? 20) : 20,
      100,
    );

    const base: FindOptionsWhere<DspApplication> = { orgId };
    if (query.status) {
      base.status = query.status as DspApplicationStatus;
    }
    this.assignBoolean(
      base,
      'emergencyShiftCoverage',
      query.emergencyShiftCoverage,
    );
    this.assignBoolean(base, 'ableToTransport', query.ableToTransport);
    this.assignBoolean(base, 'hasOwnVehicle', query.hasOwnVehicle);
    this.assignBoolean(
      base,
      'medicationManagement',
      query.medicationManagement,
    );
    this.assignBoolean(base, 'medicalEquipment', query.medicalEquipment);
    this.assignBoolean(base, 'pbspSupport', query.pbspSupport);
    this.assignBoolean(base, 'oisCertification', query.oisCertification);
    if (query.county) base.county = query.county;
    if (query.state) base.state = query.state;

    const needsSelectionFilter = Boolean(
      query.employmentTypeId ||
      query.milesId ||
      query.nurseSkillId ||
      query.oisLevelId ||
      query.languageId ||
      query.timeRangeId,
    );

    let items: DspApplication[];
    let total: number;

    if (!needsSelectionFilter) {
      const term = query.search?.trim();
      const where:
        | FindOptionsWhere<DspApplication>[]
        | FindOptionsWhere<DspApplication> = term
        ? (['firstName', 'lastName', 'email'] as const).map((field) => ({
            ...base,
            [field]: ILike(`%${term}%`),
          }))
        : base;
      [items, total] = await this.applicationRepository.findAndCount({
        where,
        order: { submittedAt: 'DESC' },
        skip: (page - 1) * limit,
        take: limit,
      });
    } else {
      const qb = this.applicationRepository
        .createQueryBuilder('app')
        .where('app.orgId = :orgId', { orgId });

      if (query.status) {
        qb.andWhere('app.status = :status', { status: query.status });
      }
      if (query.search) {
        const term = `%${query.search.trim()}%`;
        qb.andWhere(
          '(app.firstName ILIKE :term OR app.lastName ILIKE :term OR app.email ILIKE :term)',
          { term },
        );
      }

      this.applyBooleanFilter(
        qb,
        'emergencyShiftCoverage',
        query.emergencyShiftCoverage,
      );
      this.applyBooleanFilter(qb, 'ableToTransport', query.ableToTransport);
      this.applyBooleanFilter(qb, 'hasOwnVehicle', query.hasOwnVehicle);
      this.applyBooleanFilter(
        qb,
        'medicationManagement',
        query.medicationManagement,
      );
      this.applyBooleanFilter(qb, 'medicalEquipment', query.medicalEquipment);
      this.applyBooleanFilter(qb, 'pbspSupport', query.pbspSupport);
      this.applyBooleanFilter(qb, 'oisCertification', query.oisCertification);

      if (query.county) {
        qb.andWhere('LOWER(app.county) = :county', {
          county: query.county.toLowerCase(),
        });
      }
      if (query.state) {
        qb.andWhere('LOWER(app.state) = :state', {
          state: query.state.toLowerCase(),
        });
      }

      this.applySelectionFilter(qb, 'employmentType', query.employmentTypeId);
      this.applySelectionFilter(qb, 'miles', query.milesId);
      this.applySelectionFilter(qb, 'nurseSkill', query.nurseSkillId);
      this.applySelectionFilter(qb, 'oisLevel', query.oisLevelId);
      this.applySelectionFilter(qb, 'language', query.languageId);

      if (query.timeRangeId && query.weekday) {
        qb.andWhere(
          `EXISTS (
          SELECT 1 FROM dsp_application_selections sel
          WHERE sel.application_id = app.id
            AND sel.system_config_id = :trId
            AND sel.weekday = :trWeekday
        )`,
          { trId: query.timeRangeId, trWeekday: query.weekday },
        );
      } else if (query.timeRangeId) {
        this.applySelectionFilter(qb, 'timeRange', query.timeRangeId);
      }

      [items, total] = await qb
        .orderBy('app.submittedAt', 'DESC')
        .skip((page - 1) * limit)
        .take(limit)
        .getManyAndCount();
    }

    const emails = items.map((a) => a.email.toLowerCase());
    const existingUsers =
      emails.length > 0
        ? await this.userRepository
            .createQueryBuilder('u')
            .select(['u.id', 'u.email'])
            .where('LOWER(u.email) IN (:...emails)', { emails })
            .andWhere('u.deletedAt IS NULL')
            .getMany()
        : [];
    const existingEmailSet = new Set(
      existingUsers.map((u) => u.email.toLowerCase()),
    );

    return {
      items: items.map((a) => ({
        id: a.id,
        firstName: a.firstName,
        lastName: a.lastName,
        email: a.email,
        phone: a.phone,
        county: a.county,
        state: a.state,
        status: a.status,
        submittedAt: a.submittedAt,
        emailAlreadyUser: existingEmailSet.has(a.email.toLowerCase()),
      })),
      total,
      page,
      limit,
    };
  }

  private assignBoolean(
    where: FindOptionsWhere<DspApplication>,
    field: keyof Pick<
      DspApplication,
      | 'emergencyShiftCoverage'
      | 'ableToTransport'
      | 'hasOwnVehicle'
      | 'medicationManagement'
      | 'medicalEquipment'
      | 'pbspSupport'
      | 'oisCertification'
    >,
    value: boolean | undefined,
  ) {
    if (value === true || value === false) {
      where[field] = value;
    }
  }

  private applyBooleanFilter(
    qb: SelectQueryBuilder<DspApplication>,
    field: string,
    value: boolean | undefined,
  ) {
    if (value !== undefined) {
      qb.andWhere(`app.${field} = :${field}`, { [field]: value });
    }
  }

  private applySelectionFilter(
    qb: SelectQueryBuilder<DspApplication>,
    alias: string,
    configId: string | undefined,
  ) {
    if (!configId) return;
    qb.andWhere(
      `EXISTS (
        SELECT 1 FROM dsp_application_selections sel
        WHERE sel.application_id = app.id
          AND sel.system_config_id = :${alias}Id
      )`,
      { [`${alias}Id`]: configId },
    );
  }

  // ─── Admin: detail ─────────────────────────────────────────────

  async getDetail(orgId: string, applicationId: string) {
    const app = await this.applicationRepository.findOne({
      where: { id: applicationId, orgId },
    });
    if (!app) throw new NotFoundException('Application not found');

    const selections = await this.selectionRepository.find({
      where: { applicationId: app.id },
      relations: ['systemConfig'],
      order: { createdAt: 'ASC' },
    });

    const emailExists = await this.userRepository.findOne({
      where: {
        email: Raw((alias) => `LOWER(${alias}) = :email`, {
          email: app.email.toLowerCase(),
        }),
        deletedAt: IsNull(),
      },
      select: ['id'],
    });

    return {
      ...app,
      selections: selections.map((s) => ({
        systemConfigId: s.systemConfigId,
        category: s.systemConfig.category,
        label: s.systemConfig.label,
        weekday: s.weekday,
        explanation: s.explanation,
      })),
      emailAlreadyUser: !!emailExists,
      existingUserId: emailExists?.id ?? null,
    };
  }

  // ─── Admin: archive ────────────────────────────────────────────

  async archive(orgId: string, applicationId: string) {
    const app = await this.applicationRepository.findOne({
      where: { id: applicationId, orgId },
    });
    if (!app) throw new NotFoundException('Application not found');
    app.status = DspApplicationStatus.ARCHIVED;
    await this.applicationRepository.save(app);
    return { id: app.id, status: app.status };
  }
}
