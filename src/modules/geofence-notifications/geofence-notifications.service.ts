import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { UserStatus } from '@common/constants';
import { successResponse } from '@common/utils';
import {
  actionCenterNotificationChannel,
  withActionCenterDeepLink,
} from '@modules/action-item/utils/action-center-notification-deep-link.util';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { MailService } from '@shared/mail/mail.service';
import { Repository } from 'typeorm';
import {
  CreateGeofenceNotificationSettingDto,
  ReplaceGeofenceNotificationSettingsDto,
  UpdateGeofenceNotificationSettingDto,
} from './dto/geofence-notification-setting.dto';
import { GeofenceNotificationDeliveryLog } from './entities/geofence-notification-delivery-log.entity';
import { GeofenceNotificationSetting } from './entities/geofence-notification-setting.entity';
import {
  GeofenceNotificationChannel,
  GeofenceNotificationFrequencyKind,
} from './geofence-notification.types';

type DispatchContext = {
  visit: Visit;
  distanceKm: number;
  actionItemId: string;
};

@Injectable()
export class GeofenceNotificationsService {
  private readonly logger = new Logger(GeofenceNotificationsService.name);

  constructor(
    @InjectRepository(GeofenceNotificationSetting)
    private readonly settingRepository: Repository<GeofenceNotificationSetting>,
    @InjectRepository(GeofenceNotificationDeliveryLog)
    private readonly deliveryLogRepository: Repository<GeofenceNotificationDeliveryLog>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(GroupMember)
    private readonly groupMemberRepository: Repository<GroupMember>,
    private readonly mailService: MailService,
    private readonly notificationService: NotificationService,
  ) {}

  async findAll(orgId: string) {
    const settings = await this.settingRepository.find({
      where: { orgId },
      order: { createdAt: 'DESC' },
    });
    return successResponse(settings, 'Geofence notification settings fetched');
  }

  async create(
    orgId: string,
    actorUserId: string,
    dto: CreateGeofenceNotificationSettingDto,
  ) {
    this.validateWritePayload(dto);

    const setting = this.settingRepository.create({
      orgId,
      name: dto.name.trim(),
      dspIds: dto.dspIds ?? [],
      userIds: dto.userIds ?? [],
      groupIds: dto.groupIds ?? [],
      channels: dto.channels,
      frequencyKind: dto.frequencyKind,
      intervalHours:
        dto.frequencyKind === GeofenceNotificationFrequencyKind.EVERY_N_HOURS
          ? (dto.intervalHours ?? null)
          : null,
      timesPerDay:
        dto.frequencyKind === GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY
          ? (dto.timesPerDay ?? null)
          : null,
      isActive: dto.isActive ?? true,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });

    const saved = await this.settingRepository.save(setting);
    return successResponse(saved, 'Geofence notification setting created');
  }

  async update(
    id: string,
    orgId: string,
    actorUserId: string,
    dto: UpdateGeofenceNotificationSettingDto,
  ) {
    const setting = await this.settingRepository.findOne({
      where: { id, orgId },
    });
    if (!setting) {
      throw new NotFoundException('Geofence notification setting not found');
    }

    const nextFrequencyKind = dto.frequencyKind ?? setting.frequencyKind;
    this.validateWritePayload({
      name: dto.name ?? setting.name,
      dspIds: dto.dspIds ?? setting.dspIds,
      userIds: dto.userIds ?? setting.userIds,
      groupIds: dto.groupIds ?? setting.groupIds,
      channels: dto.channels ?? setting.channels,
      frequencyKind: nextFrequencyKind,
      intervalHours:
        dto.intervalHours !== undefined
          ? (dto.intervalHours ?? undefined)
          : (setting.intervalHours ?? undefined),
      timesPerDay:
        dto.timesPerDay !== undefined
          ? (dto.timesPerDay ?? undefined)
          : (setting.timesPerDay ?? undefined),
    });

    if (dto.name !== undefined) setting.name = dto.name.trim();
    if (dto.dspIds !== undefined) setting.dspIds = dto.dspIds;
    if (dto.userIds !== undefined) setting.userIds = dto.userIds;
    if (dto.groupIds !== undefined) setting.groupIds = dto.groupIds;
    if (dto.channels !== undefined) setting.channels = dto.channels;
    if (dto.frequencyKind !== undefined) {
      setting.frequencyKind = dto.frequencyKind;
    }
    if (dto.intervalHours !== undefined) {
      setting.intervalHours = dto.intervalHours;
    } else if (
      nextFrequencyKind !== GeofenceNotificationFrequencyKind.EVERY_N_HOURS
    ) {
      setting.intervalHours = null;
    }
    if (dto.timesPerDay !== undefined) {
      setting.timesPerDay = dto.timesPerDay;
    } else if (
      nextFrequencyKind !== GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY
    ) {
      setting.timesPerDay = null;
    }
    if (dto.isActive !== undefined) setting.isActive = dto.isActive;
    setting.updatedBy = actorUserId;

    const saved = await this.settingRepository.save(setting);
    return successResponse(saved, 'Geofence notification setting updated');
  }

  async remove(id: string, orgId: string, actorUserId: string) {
    const setting = await this.settingRepository.findOne({
      where: { id, orgId },
    });
    if (!setting) {
      throw new NotFoundException('Geofence notification setting not found');
    }

    setting.deletedBy = actorUserId;
    setting.isActive = false;
    await this.settingRepository.save(setting);
    await this.settingRepository.softRemove(setting);
    return successResponse({ id }, 'Geofence notification setting deleted');
  }

  async replaceAll(
    orgId: string,
    actorUserId: string,
    dto: ReplaceGeofenceNotificationSettingsDto,
  ) {
    for (const rule of dto.rules) {
      if (!rule.dspId) {
        throw new BadRequestException('DSP is required for each rule');
      }
      if (rule.userIds.length === 0 && rule.groupIds.length === 0) {
        throw new BadRequestException(
          'Each rule requires at least one user or user group',
        );
      }
      const channels =
        rule.channels ??
        dto.channels ??
        ([GeofenceNotificationChannel.IN_APP] as GeofenceNotificationChannel[]);
      this.validateWritePayload({
        name: 'rule',
        dspIds: [rule.dspId],
        userIds: rule.userIds,
        groupIds: rule.groupIds,
        channels,
        frequencyKind: rule.frequencyKind,
        intervalHours: rule.intervalHours,
        timesPerDay: rule.timesPerDay,
      });
    }

    const existing = await this.settingRepository.find({ where: { orgId } });
    const incomingIds = new Set(
      dto.rules.map((rule) => rule.id).filter(Boolean) as string[],
    );

    for (const setting of existing) {
      if (!incomingIds.has(setting.id)) {
        setting.deletedBy = actorUserId;
        setting.isActive = false;
        await this.settingRepository.save(setting);
        await this.settingRepository.softRemove(setting);
      }
    }

    const saved: GeofenceNotificationSetting[] = [];
    for (let index = 0; index < dto.rules.length; index += 1) {
      const rule = dto.rules[index];
      const dspIds = [rule.dspId];
      const name = `Geofence DSP ${index + 1}`;
      const channels =
        rule.channels ??
        dto.channels ??
        ([GeofenceNotificationChannel.IN_APP] as GeofenceNotificationChannel[]);

      if (rule.id) {
        const current = existing.find((item) => item.id === rule.id);
        if (current) {
          current.name = name;
          current.dspIds = dspIds;
          current.userIds = rule.userIds;
          current.groupIds = rule.groupIds;
          current.channels = channels;
          current.frequencyKind = rule.frequencyKind;
          current.intervalHours =
            rule.frequencyKind ===
            GeofenceNotificationFrequencyKind.EVERY_N_HOURS
              ? (rule.intervalHours ?? null)
              : null;
          current.timesPerDay =
            rule.frequencyKind ===
            GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY
              ? (rule.timesPerDay ?? null)
              : null;
          current.isActive = true;
          current.updatedBy = actorUserId;
          saved.push(await this.settingRepository.save(current));
          continue;
        }
      }

      const created = this.settingRepository.create({
        orgId,
        name,
        dspIds,
        userIds: rule.userIds,
        groupIds: rule.groupIds,
        channels,
        frequencyKind: rule.frequencyKind,
        intervalHours:
          rule.frequencyKind === GeofenceNotificationFrequencyKind.EVERY_N_HOURS
            ? (rule.intervalHours ?? null)
            : null,
        timesPerDay:
          rule.frequencyKind ===
          GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY
            ? (rule.timesPerDay ?? null)
            : null,
        isActive: true,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      });
      saved.push(await this.settingRepository.save(created));
    }

    return successResponse(saved, 'Geofence notification settings saved');
  }

  async dispatchForGeoFenceViolation(context: DispatchContext): Promise<void> {
    const { visit, distanceKm, actionItemId } = context;
    if (!visit.orgId || !visit.dspId) return;

    const settings = await this.settingRepository.find({
      where: {
        orgId: visit.orgId,
        isActive: true,
      },
    });

    const matchingSettings = settings.filter((setting) =>
      this.settingMatchesDsp(setting, visit.dspId),
    );

    if (matchingSettings.length === 0) {
      this.logger.debug(
        `[GeoFence] No active notification settings matched DSP ${visit.dspId} in org ${visit.orgId}`,
      );
      return;
    }

    const message = this.buildMessageContent(visit, distanceKm, actionItemId);

    for (const setting of matchingSettings) {
      const recipientIds = await this.resolveSettingRecipientIds(
        setting,
        visit.orgId,
      );
      if (recipientIds.length === 0) continue;

      const recipients = await this.userRepository
        .createQueryBuilder('user')
        .innerJoin(OrgUser, 'ou', 'ou.userId = user.id AND ou.orgId = :orgId', {
          orgId: visit.orgId,
        })
        .where('user.id IN (:...ids)', { ids: recipientIds })
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .andWhere('user.deletedAt IS NULL')
        .getMany();

      for (const channel of this.normalizeChannels(setting.channels)) {
        for (const recipient of recipients) {
          const allowed = await this.shouldSendNotification(
            setting,
            recipient.id,
            channel,
            visit.id,
          );
          if (!allowed) continue;

          try {
            if (channel === GeofenceNotificationChannel.EMAIL) {
              if (!recipient.email) {
                this.logger.warn(
                  `[GeoFence] Skipping EMAIL for user ${recipient.id}: no email on file`,
                );
                continue;
              }
              const recipientName =
                `${recipient.firstName ?? ''} ${recipient.lastName ?? ''}`.trim() ||
                'there';
              await this.mailService.sendGeofenceAlertMail({
                to: recipient.email,
                subject: message.subject,
                recipientName,
                dspName: message.dspName,
                clientName: message.clientName,
                distanceKm: message.distanceKm,
                distanceMiles: message.distanceMiles,
                actionCenterUrl: message.actionCenterUrl,
              });
            } else if (channel === GeofenceNotificationChannel.IN_APP) {
              await this.notificationService.saveAndEmitBulkNotifications([
                {
                  userId: recipient.id,
                  event: NotificatinEvent.ACTION_CENTER_UPDATE,
                  title: message.subject,
                  message: withActionCenterDeepLink(message.body, actionItemId),
                  channel: actionCenterNotificationChannel(actionItemId),
                  status: NotificationStatus.UNREAD,
                },
              ]);
            }

            await this.deliveryLogRepository.save(
              this.deliveryLogRepository.create({
                orgId: visit.orgId,
                settingId: setting.id,
                visitId: visit.id,
                recipientUserId: recipient.id,
                channel,
              }),
            );
          } catch (error) {
            this.logger.warn(
              `Failed geofence notification (${channel}) for setting ${setting.id}, user ${recipient.id}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        }
      }
    }
  }

  private validateWritePayload(payload: {
    name: string;
    dspIds: string[];
    userIds: string[];
    groupIds: string[];
    channels: GeofenceNotificationChannel[];
    frequencyKind: GeofenceNotificationFrequencyKind;
    intervalHours?: number;
    timesPerDay?: number;
  }) {
    if (!payload.dspIds.length) {
      throw new BadRequestException('DSP is required for each rule');
    }

    if (payload.userIds.length === 0 && payload.groupIds.length === 0) {
      throw new BadRequestException(
        'At least one user or user group recipient is required',
      );
    }

    if (
      payload.frequencyKind ===
        GeofenceNotificationFrequencyKind.EVERY_N_HOURS &&
      !payload.intervalHours
    ) {
      throw new BadRequestException(
        'Interval hours is required for Every N hours frequency',
      );
    }

    if (
      payload.frequencyKind ===
        GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY &&
      !payload.timesPerDay
    ) {
      throw new BadRequestException(
        'Times per day is required for N times per day frequency',
      );
    }
  }

  private settingMatchesDsp(
    setting: GeofenceNotificationSetting,
    dspId: string,
  ): boolean {
    return setting.dspIds.includes(dspId);
  }

  private async resolveSettingRecipientIds(
    setting: GeofenceNotificationSetting,
    orgId: string,
  ): Promise<string[]> {
    const ids = new Set<string>(setting.userIds);

    if (setting.groupIds.length > 0) {
      const members = await this.groupMemberRepository
        .createQueryBuilder('member')
        .innerJoin('member.group', 'group')
        .innerJoin('member.user', 'user')
        .innerJoin(
          OrgUser,
          'ou',
          'ou.userId = member.userId AND ou.orgId = :orgId',
          { orgId },
        )
        .where('member.groupId IN (:...groupIds)', {
          groupIds: setting.groupIds,
        })
        .andWhere('group.orgId = :orgId', { orgId })
        .andWhere('user.deletedAt IS NULL')
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .select(['member.userId'])
        .getMany();

      members.forEach((member) => ids.add(member.userId));
    }

    return [...ids];
  }

  private async shouldSendNotification(
    setting: GeofenceNotificationSetting,
    recipientUserId: string,
    channel: GeofenceNotificationChannel,
    visitId: string,
  ): Promise<boolean> {
    switch (setting.frequencyKind) {
      case GeofenceNotificationFrequencyKind.ONCE_PER_SHIFT: {
        const existing = await this.deliveryLogRepository.findOne({
          where: {
            settingId: setting.id,
            recipientUserId,
            channel,
            visitId,
          },
        });
        return !existing;
      }
      case GeofenceNotificationFrequencyKind.DAILY: {
        const startOfDay = this.startOfUtcDay(new Date());
        const count = await this.deliveryLogRepository
          .createQueryBuilder('log')
          .where('log.setting_id = :settingId', { settingId: setting.id })
          .andWhere('log.recipient_user_id = :recipientUserId', {
            recipientUserId,
          })
          .andWhere('log.channel = :channel', { channel })
          .andWhere('log.sent_at >= :startOfDay', { startOfDay })
          .getCount();
        return count === 0;
      }
      case GeofenceNotificationFrequencyKind.WEEKLY: {
        const startOfWeek = this.startOfUtcWeek(new Date());
        const count = await this.deliveryLogRepository
          .createQueryBuilder('log')
          .where('log.setting_id = :settingId', { settingId: setting.id })
          .andWhere('log.recipient_user_id = :recipientUserId', {
            recipientUserId,
          })
          .andWhere('log.channel = :channel', { channel })
          .andWhere('log.sent_at >= :startOfWeek', { startOfWeek })
          .getCount();
        return count === 0;
      }
      case GeofenceNotificationFrequencyKind.EVERY_N_HOURS: {
        const intervalHours = setting.intervalHours ?? 1;
        const cutoff = new Date(Date.now() - intervalHours * 60 * 60 * 1000);
        const recent = await this.deliveryLogRepository
          .createQueryBuilder('log')
          .where('log.setting_id = :settingId', { settingId: setting.id })
          .andWhere('log.recipient_user_id = :recipientUserId', {
            recipientUserId,
          })
          .andWhere('log.channel = :channel', { channel })
          .andWhere('log.sent_at >= :cutoff', { cutoff })
          .getOne();
        return !recent;
      }
      case GeofenceNotificationFrequencyKind.N_TIMES_PER_DAY: {
        const limit = setting.timesPerDay ?? 1;
        const startOfDay = this.startOfUtcDay(new Date());
        const count = await this.deliveryLogRepository
          .createQueryBuilder('log')
          .where('log.setting_id = :settingId', { settingId: setting.id })
          .andWhere('log.recipient_user_id = :recipientUserId', {
            recipientUserId,
          })
          .andWhere('log.channel = :channel', { channel })
          .andWhere('log.sent_at >= :startOfDay', { startOfDay })
          .getCount();
        return count < limit;
      }
      default:
        return true;
    }
  }

  private buildMessageContent(
    visit: Visit,
    distanceKm: number,
    actionItemId: string,
  ) {
    const dspName = visit.dsp
      ? `${visit.dsp.firstName ?? ''} ${visit.dsp.lastName ?? ''}`.trim()
      : 'A DSP';
    const clientName = visit.patient
      ? `${visit.patient.firstName ?? ''} ${visit.patient.lastName ?? ''}`.trim()
      : 'a client';
    const distanceKmFormatted = distanceKm.toFixed(2);
    const distanceMiles = (distanceKm * 0.621371).toFixed(2);
    const frontendBase = process.env.FRONTEND_URL?.replace(/\/$/, '') ?? '';
    const actionCenterUrl = frontendBase
      ? `${frontendBase}/admin/action-center?actionItemId=${actionItemId}`
      : undefined;

    const subject = `Geofence Alert: ${dspName} is outside range`;
    const body = [
      `${dspName} is outside the configured geofence for ${clientName}.`,
      // `Distance from client location: ${distanceKmFormatted} km (${distanceMiles} mi).`,
    ].join(' ');

    return {
      subject,
      body,
      dspName,
      clientName,
      distanceKm: distanceKmFormatted,
      distanceMiles,
      actionCenterUrl,
    };
  }

  private normalizeChannels(
    channels: GeofenceNotificationChannel[] | string[],
  ): GeofenceNotificationChannel[] {
    const allowed = new Set<string>(Object.values(GeofenceNotificationChannel));
    return channels.flatMap((channel) => {
      const rawChannel = String(channel);
      const normalized =
        rawChannel === 'TEXT' ? GeofenceNotificationChannel.IN_APP : rawChannel;
      return allowed.has(normalized)
        ? [normalized as GeofenceNotificationChannel]
        : [];
    });
  }

  private startOfUtcDay(date: Date): Date {
    return new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
  }

  private startOfUtcWeek(date: Date): Date {
    const day = date.getUTCDay();
    const diff = day === 0 ? 6 : day - 1;
    const start = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
    start.setUTCDate(start.getUTCDate() - diff);
    return start;
  }
}
