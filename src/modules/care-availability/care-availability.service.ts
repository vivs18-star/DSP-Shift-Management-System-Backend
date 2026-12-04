import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User } from '@modules/user/entities/user.entity';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import { normalizeCareAvailability } from './care-availability.rules';
import type { NormalizedCareSelection } from './care-availability.rules';
import { DspCareProfile } from './entities/dsp-care-profile.entity';
import { DspCareSelection } from './entities/dsp-care-selection.entity';
import { UpsertCareAvailabilityDto } from './dto/upsert-care-availability.dto';

export type CareAvailabilityResponse = {
  acceptingNewClients: boolean;
  emergencyShiftCoverage: boolean;
  ableToTransport: boolean;
  hasOwnVehicle: boolean;
  medicationManagement: boolean;
  medicalEquipment: boolean;
  pbspSupport: boolean;
  oisCertification: boolean;
  aboutMe: string | null;
  selections: NormalizedCareSelection[];
};

@Injectable()
export class CareAvailabilityService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(DspCareProfile)
    private readonly profileRepository: Repository<DspCareProfile>,
    @InjectRepository(DspCareSelection)
    private readonly selectionRepository: Repository<DspCareSelection>,
    @InjectRepository(SystemConfig)
    private readonly systemConfigRepository: Repository<SystemConfig>,
  ) {}

  private async assertDspInOrg(orgId: string, userId: string): Promise<void> {
    const user = await this.userRepository.findOne({
      where: { id: userId, userOrgs: { orgId } },
      relations: ['role'],
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.role?.slug !== 'DSP') {
      throw new BadRequestException('Care availability is only for DSPs');
    }
  }

  async getForUser(
    orgId: string,
    userId: string,
  ): Promise<CareAvailabilityResponse> {
    await this.assertDspInOrg(orgId, userId);

    const profile = await this.profileRepository.findOne({
      where: { orgId, userId },
    });
    if (!profile) {
      return {
        acceptingNewClients: false,
        emergencyShiftCoverage: false,
        ableToTransport: false,
        hasOwnVehicle: false,
        medicationManagement: false,
        medicalEquipment: false,
        pbspSupport: false,
        oisCertification: false,
        aboutMe: null,
        selections: [],
      };
    }

    const rows = await this.selectionRepository.find({
      where: { profileId: profile.id },
      relations: ['systemConfig'],
      withDeleted: true,
      order: { createdAt: 'ASC' },
    });

    return {
      acceptingNewClients: profile.acceptingNewClients,
      emergencyShiftCoverage: profile.emergencyShiftCoverage,
      ableToTransport: profile.ableToTransport,
      hasOwnVehicle: profile.hasOwnVehicle,
      medicationManagement: profile.medicationManagement,
      medicalEquipment: profile.medicalEquipment,
      pbspSupport: profile.pbspSupport,
      oisCertification: profile.oisCertification,
      aboutMe: profile.aboutMe ?? null,
      selections: rows.map((row) => ({
        systemConfigId: row.systemConfigId,
        category: row.systemConfig
          .category as NormalizedCareSelection['category'],
        label: row.systemConfig.label,
        weekday: row.weekday,
        explanation: row.explanation,
        retired: Boolean(row.systemConfig.deletedAt),
      })),
    };
  }

  async replaceForUser(
    orgId: string,
    userId: string,
    dto: UpsertCareAvailabilityDto,
  ): Promise<CareAvailabilityResponse> {
    await this.assertDspInOrg(orgId, userId);

    const existingProfile = await this.profileRepository.findOne({
      where: { orgId, userId },
    });
    const existingRows = existingProfile
      ? await this.selectionRepository.find({
          where: { profileId: existingProfile.id },
          withDeleted: true,
        })
      : [];

    const requestedIds = [
      ...new Set(dto.selections.map((selection) => selection.systemConfigId)),
    ];
    const configs = requestedIds.length
      ? await this.systemConfigRepository.find({
          where: { id: In(requestedIds), orgId },
          withDeleted: true,
        })
      : [];

    const normalized = normalizeCareAvailability({
      orgId,
      oisCertification: dto.oisCertification,
      aboutMe: dto.aboutMe,
      existingConfigIds: existingRows.map((row) => row.systemConfigId),
      configs: configs.map((config) => ({
        id: config.id,
        orgId: config.orgId,
        category: config.category,
        label: config.label,
        deletedAt: config.deletedAt,
      })),
      selections: dto.selections,
    });
    if (!normalized.ok) {
      throw new BadRequestException(normalized.message);
    }

    await this.profileRepository.manager.transaction(async (manager) => {
      const current = await manager.findOne(DspCareProfile, {
        where: { orgId, userId },
      });
      const profile = await manager.save(DspCareProfile, {
        ...(current ?? {}),
        orgId,
        userId,
        acceptingNewClients: dto.acceptingNewClients,
        emergencyShiftCoverage: dto.emergencyShiftCoverage,
        ableToTransport: dto.ableToTransport,
        hasOwnVehicle: dto.hasOwnVehicle,
        medicationManagement: dto.medicationManagement,
        medicalEquipment: dto.medicalEquipment,
        pbspSupport: dto.pbspSupport,
        oisCertification: dto.oisCertification,
        aboutMe: normalized.aboutMe,
      });

      await manager.delete(DspCareSelection, { profileId: profile.id });
      if (normalized.selections.length > 0) {
        await manager.insert(
          DspCareSelection,
          normalized.selections.map((selection) => ({
            profileId: profile.id,
            systemConfigId: selection.systemConfigId,
            weekday: selection.weekday,
            explanation: selection.explanation,
          })),
        );
      }
    });

    return this.getForUser(orgId, userId);
  }
}
