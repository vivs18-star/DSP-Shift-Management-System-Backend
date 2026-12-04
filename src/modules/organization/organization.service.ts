import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Organization } from './entities/organization.entity';
import { Repository } from 'typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ensureUnityAdminClient } from '@modules/patient/unity-admin-client';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { ACTIVITY_LOGS } from '@common/constants';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import {
  GeofenceDistanceUnit,
  resolveClockOutReminderSettings,
} from '@common/constants/clock-out-reminder.constants';
import { DEFAULT_GEOFENCE_SUGGESTION_CLOCK_IN_COUNT } from '@common/constants/geofence-suggestion.constants';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { SystemConfigService } from '@modules/system-config/system-config.service';
@Injectable()
export class OrganizationService {
  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepository: Repository<OrgUser>,
    private readonly activityLogger: ActivityLogsService,
    private readonly actionItemService: ActionItemService,
    private readonly systemConfigService: SystemConfigService,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
  ) {}

  async create(createOrganizationDto: CreateOrganizationDto) {
    const org = this.organizationRepository.create(createOrganizationDto);
    const saved = await this.organizationRepository.save(org);
    await this.systemConfigService.seedCareAvailabilityForOrg(saved.id);
    await ensureUnityAdminClient(this.patientRepository, saved.id);
    return saved;
  }

  findAll() {
    return this.organizationRepository.find();
  }

  async findByName(name: string) {
    return await this.organizationRepository.findOne({ where: { name } });
  }

  async findById(id: string) {
    return await this.organizationRepository.findOne({ where: { id } });
  }

  async getSystemSettings(orgId: string, userId?: string) {
    const org = await this.findById(orgId);
    if (!org) {
      throw new NotFoundException(`Organization ${orgId} not found`);
    }
    const now = new Date();

    let userOverride: OrgUser | null = null;
    if (userId) {
      userOverride = await this.orgUserRepository.findOne({
        where: { orgId, userId },
      });
    }

    const effectiveClockOutReminder = resolveClockOutReminderSettings(
      {
        distanceValue: Number(org.clockOutReminderDistanceValue),
        distanceUnit: org.clockOutReminderDistanceUnit as GeofenceDistanceUnit,
        hours: Number(org.clockOutReminderHours),
      },
      userOverride
        ? {
            distanceValue:
              userOverride.clockOutReminderDistanceValue !== null
                ? Number(userOverride.clockOutReminderDistanceValue)
                : null,
            distanceUnit:
              (userOverride.clockOutReminderDistanceUnit as GeofenceDistanceUnit) ??
              null,
            hours:
              userOverride.clockOutReminderHours !== null
                ? Number(userOverride.clockOutReminderHours)
                : null,
          }
        : null,
    );

    return {
      ...org,
      dspViewBlockOrder: org.dspViewBlockOrder ?? null,
      effectiveClockOutReminder,
      serverTimeMeta: {
        nowEpochMs: now.getTime(),
        timezoneOffsetMinutes: -now.getTimezoneOffset(),
      },
    };
  }

  async update(id: string, updateOrganizationDto: UpdateOrganizationDto) {
    await this.organizationRepository.update(id, updateOrganizationDto);
    return this.findById(id);
  }

  async updateSettings(
    id: string,
    updateOrganizationDto: UpdateOrganizationDto,
    actorUserId?: string,
  ) {
    const org = await this.findById(id);
    if (!org) {
      await this.activityLogger.failure(ACTIVITY_LOGS.UPDATE_SYSTEM_SETTINGS, {
        actorUserId,
        orgId: id,
        resource: 'Organization',
        description: `Failed to update organization settings ${id}: Organization not found`,
      });
      throw new NotFoundException(`Organization ${id} not found`);
    }

    const patch: Partial<CreateOrganizationDto> & { updatedBy?: string } = {
      updatedBy: actorUserId,
    };
    if (updateOrganizationDto.geofenceTolerance !== undefined) {
      patch.geofenceTolerance = updateOrganizationDto.geofenceTolerance;
    }
    if (updateOrganizationDto.geofenceToleranceUnit !== undefined) {
      patch.geofenceToleranceUnit = updateOrganizationDto.geofenceToleranceUnit;
    }
    if (updateOrganizationDto.geofenceSuggestionClockInCount !== undefined) {
      patch.geofenceSuggestionClockInCount =
        updateOrganizationDto.geofenceSuggestionClockInCount;
    }
    if (updateOrganizationDto.dataRetention !== undefined) {
      patch.dataRetention = updateOrganizationDto.dataRetention;
    }
    if (updateOrganizationDto.clockOutReminderDistanceValue !== undefined) {
      patch.clockOutReminderDistanceValue =
        updateOrganizationDto.clockOutReminderDistanceValue;
    }
    if (updateOrganizationDto.clockOutReminderDistanceUnit !== undefined) {
      patch.clockOutReminderDistanceUnit =
        updateOrganizationDto.clockOutReminderDistanceUnit;
    }
    if (updateOrganizationDto.clockOutReminderHours !== undefined) {
      patch.clockOutReminderHours = updateOrganizationDto.clockOutReminderHours;
    }
    if (updateOrganizationDto.completedShiftsLockValue !== undefined) {
      patch.completedShiftsLockValue =
        updateOrganizationDto.completedShiftsLockValue;
    }
    if (updateOrganizationDto.completedShiftsLockUnit !== undefined) {
      patch.completedShiftsLockUnit =
        updateOrganizationDto.completedShiftsLockUnit;
    }
    if (updateOrganizationDto.carePlanRenewalEnabled !== undefined) {
      patch.carePlanRenewalEnabled =
        updateOrganizationDto.carePlanRenewalEnabled;
    }
    if (updateOrganizationDto.carePlanRenewalDays !== undefined) {
      patch.carePlanRenewalDays = updateOrganizationDto.carePlanRenewalDays;
    }
    if (updateOrganizationDto.carePlanRenewalCheckTime !== undefined) {
      patch.carePlanRenewalCheckTime =
        updateOrganizationDto.carePlanRenewalCheckTime;
    }
    if (updateOrganizationDto.dspViewBlockOrder !== undefined) {
      patch.dspViewBlockOrder = updateOrganizationDto.dspViewBlockOrder;
    }
    if (updateOrganizationDto.familyCurrentShiftNotesVisible !== undefined) {
      patch.familyCurrentShiftNotesVisible =
        updateOrganizationDto.familyCurrentShiftNotesVisible;
    }
    if (updateOrganizationDto.familyPreviousShiftNotesVisible !== undefined) {
      patch.familyPreviousShiftNotesVisible =
        updateOrganizationDto.familyPreviousShiftNotesVisible;
    }
    if (updateOrganizationDto.mileageLowBalanceThreshold !== undefined) {
      patch.mileageLowBalanceThreshold =
        updateOrganizationDto.mileageLowBalanceThreshold;
    }

    const previousGeofenceSuggestionClockInCount =
      Number(org.geofenceSuggestionClockInCount) ||
      DEFAULT_GEOFENCE_SUGGESTION_CLOCK_IN_COUNT;
    const nextGeofenceSuggestionClockInCount =
      patch.geofenceSuggestionClockInCount;
    const thresholdCountChanged =
      nextGeofenceSuggestionClockInCount !== undefined &&
      Number(nextGeofenceSuggestionClockInCount) !==
        previousGeofenceSuggestionClockInCount;

    await this.organizationRepository.update(id, {
      ...patch,
      ...(thresholdCountChanged
        ? { geofenceSuggestionCycleStartedAt: new Date() }
        : {}),
    });

    if (thresholdCountChanged) {
      await this.actionItemService.resetGeofenceSuggestionThresholdCycle(id);
    }

    await this.activityLogger.success(ACTIVITY_LOGS.UPDATE_SYSTEM_SETTINGS, {
      actorUserId,
      orgId: id,
      resource: 'Organization',
      description: `Organization settings updated successfully`,
    });
    return this.findById(id);
  }

  async remove(id: string) {
    const org = await this.findById(id);
    if (!org) {
      throw new NotFoundException(`Organization ${id} not found`);
    }
    await this.organizationRepository.softDelete(id);
    return { id, deleted: true };
  }
}
