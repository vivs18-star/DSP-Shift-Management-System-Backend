import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { successResponse } from '@common/utils';
import { toNumber } from '@common/utils/numbers';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { PatientHoursService } from '@modules/patient/patient-hours.service';
import { Patient } from '@modules/patient/entities/patient.entity';
import { Repository } from 'typeorm';
import { UpsertRemainingHoursAlertSettingDto } from './dto/remaining-hours-alert-setting.dto';
import { RemainingHoursAlertDeliveryLog } from './entities/remaining-hours-alert-delivery-log.entity';
import { RemainingHoursAlertSetting } from './entities/remaining-hours-alert-setting.entity';
import {
  RemainingHoursAlertFrequencyKind,
  REMAINING_HOURS_IN_APP_CHANNEL,
} from './remaining-hours-alert.types';

type DispatchContext = {
  patientId: string;
  orgId: string;
  visitId: string;
  dspId: string;
  monthKey: string;
};

@Injectable()
export class RemainingHoursAlertsService {
  private readonly logger = new Logger(RemainingHoursAlertsService.name);

  constructor(
    @InjectRepository(RemainingHoursAlertSetting)
    private readonly settingRepository: Repository<RemainingHoursAlertSetting>,
    @InjectRepository(RemainingHoursAlertDeliveryLog)
    private readonly deliveryLogRepository: Repository<RemainingHoursAlertDeliveryLog>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    private readonly patientHoursService: PatientHoursService,
    private readonly notificationService: NotificationService,
  ) {}

  async findForOrg(orgId: string) {
    const setting = await this.settingRepository.findOne({
      where: { orgId, isActive: true },
      order: { updatedAt: 'DESC' },
    });
    return successResponse(
      setting ?? null,
      'Remaining hours alert settings fetched',
    );
  }

  async upsert(
    orgId: string,
    actorUserId: string,
    dto: UpsertRemainingHoursAlertSettingDto,
  ) {
    this.validateWritePayload(dto);

    const normalizedThresholds = [...new Set(dto.warningThresholds.map(Number))]
      .filter((value) => Number.isFinite(value) && value >= 0)
      .sort((a, b) => b - a);

    if (!normalizedThresholds.length) {
      throw new BadRequestException(
        'At least one warning threshold is required',
      );
    }

    if (normalizedThresholds.length > 2) {
      throw new BadRequestException(
        'At most two warning thresholds are allowed',
      );
    }

    let setting = await this.settingRepository.findOne({
      where: { orgId },
      order: { updatedAt: 'DESC' },
    });

    if (!setting) {
      setting = this.settingRepository.create({
        orgId,
        createdBy: actorUserId,
      });
    }

    setting.warningThresholds = normalizedThresholds;
    setting.channels = [REMAINING_HOURS_IN_APP_CHANNEL];
    setting.frequencyKind = dto.frequencyKind;
    setting.intervalHours =
      dto.frequencyKind === RemainingHoursAlertFrequencyKind.EVERY_N_HOURS
        ? (dto.intervalHours ?? null)
        : null;
    setting.timesPerDay =
      dto.frequencyKind === RemainingHoursAlertFrequencyKind.N_TIMES_PER_DAY
        ? (dto.timesPerDay ?? null)
        : null;
    setting.isActive = true;
    setting.updatedBy = actorUserId;

    const saved = await this.settingRepository.save(setting);
    return successResponse(saved, 'Remaining hours alert settings saved');
  }

  async checkAndTriggerAlerts(context: DispatchContext): Promise<void> {
    const { patientId, orgId, visitId, dspId, monthKey } = context;

    const setting = await this.settingRepository.findOne({
      where: { orgId, isActive: true },
    });
    if (!setting?.warningThresholds?.length) return;

    const rgAllocatedBalance =
      await this.patientHoursService.getBalanceForMonth(
        patientId,
        orgId,
        monthKey,
      );
    const remainingHours = rgAllocatedBalance;

    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId },
    });
    if (!patient) return;

    const clientName =
      `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() || 'Client';

    const thresholds = [...setting.warningThresholds]
      .map((value) => toNumber(value))
      .sort((a, b) => a - b);

    const matchingThresholds = thresholds.filter(
      (threshold) => remainingHours <= threshold,
    );
    if (!matchingThresholds.length) return;

    // Only the most urgent (lowest) matching threshold — e.g. at 2.3 hrs with
    // thresholds [5, 3], alert for 3 hrs only, not 5 hrs.
    const threshold = matchingThresholds[0];

    const allowed = await this.shouldSendNotification(
      setting,
      patientId,
      threshold,
      monthKey,
      dspId,
      visitId,
    );
    if (!allowed) return;

    const message = this.buildMessageContent(
      clientName,
      remainingHours,
      threshold,
    );

    try {
      await this.notificationService.saveAndEmitBulkNotifications([
        {
          userId: dspId,
          event: NotificatinEvent.REMAINING_HOURS_ALERT,
          title: message.subject,
          message: message.body,
          status: NotificationStatus.UNREAD,
        },
      ]);

      await this.deliveryLogRepository.save(
        this.deliveryLogRepository.create({
          orgId,
          settingId: setting.id,
          patientId,
          thresholdHours: threshold,
          monthKey,
          visitId,
          recipientUserId: dspId,
          channel: REMAINING_HOURS_IN_APP_CHANNEL,
          remainingHoursAtSend: remainingHours,
        }),
      );
    } catch (error) {
      this.logger.warn(
        `Failed remaining hours alert for patient ${patientId}, threshold ${threshold}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private validateWritePayload(dto: UpsertRemainingHoursAlertSettingDto) {
    if (
      dto.frequencyKind === RemainingHoursAlertFrequencyKind.EVERY_N_HOURS &&
      !dto.intervalHours
    ) {
      throw new BadRequestException(
        'Interval hours is required for Every N hours frequency',
      );
    }

    if (
      dto.frequencyKind === RemainingHoursAlertFrequencyKind.N_TIMES_PER_DAY &&
      !dto.timesPerDay
    ) {
      throw new BadRequestException(
        'Times per day is required for N times per day frequency',
      );
    }
  }

  private async shouldSendNotification(
    setting: RemainingHoursAlertSetting,
    patientId: string,
    thresholdHours: number,
    monthKey: string,
    recipientUserId: string,
    visitId: string,
  ): Promise<boolean> {
    const priorLogs = await this.deliveryLogRepository.find({
      where: {
        settingId: setting.id,
        patientId,
        thresholdHours,
        monthKey,
        recipientUserId,
        channel: REMAINING_HOURS_IN_APP_CHANNEL,
      },
      order: { sentAt: 'DESC' },
    });

    if (priorLogs.length === 0) {
      return true;
    }

    switch (setting.frequencyKind) {
      case RemainingHoursAlertFrequencyKind.ONCE_PER_SHIFT: {
        return !priorLogs.some((log) => log.visitId === visitId);
      }
      case RemainingHoursAlertFrequencyKind.DAILY: {
        const startOfDay = this.startOfUtcDay(new Date());
        return !priorLogs.some((log) => log.sentAt >= startOfDay);
      }
      case RemainingHoursAlertFrequencyKind.WEEKLY: {
        const startOfWeek = this.startOfUtcWeek(new Date());
        return !priorLogs.some((log) => log.sentAt >= startOfWeek);
      }
      case RemainingHoursAlertFrequencyKind.EVERY_N_HOURS: {
        const intervalHours = setting.intervalHours ?? 1;
        const cutoff = new Date(Date.now() - intervalHours * 60 * 60 * 1000);
        return !priorLogs.some((log) => log.sentAt >= cutoff);
      }
      case RemainingHoursAlertFrequencyKind.N_TIMES_PER_DAY: {
        const limit = setting.timesPerDay ?? 1;
        const startOfDay = this.startOfUtcDay(new Date());
        const count = priorLogs.filter(
          (log) => log.sentAt >= startOfDay,
        ).length;
        return count < limit;
      }
      default:
        return false;
    }
  }

  private buildMessageContent(
    clientName: string,
    remainingHours: number,
    thresholdHours: number,
  ) {
    const subject = `Low hours alert: ${clientName} has ${remainingHours.toFixed(2)} hours remaining`;
    const body = `${clientName} has ${remainingHours.toFixed(2)} RG hours remaining (warning threshold: ${thresholdHours.toFixed(2)} hours).`;
    return { subject, body };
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
