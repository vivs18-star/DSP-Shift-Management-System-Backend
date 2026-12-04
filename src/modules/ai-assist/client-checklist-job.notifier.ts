import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserStatus } from '@common/constants';
import { combineName } from '@common/utils';
import { resolveEmailBaseUrl } from '@config/app.config';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { User } from '@modules/user/entities/user.entity';
import { MailService } from '@shared/mail/mail.service';
import {
  ClientChecklistJob,
  ClientChecklistJobStatus,
} from './entities/client-checklist-job.entity';

/** Channel value parsed by the frontend to open the job in the client form. */
export function clientChecklistJobChannel(
  clientId: string,
  jobId: string,
): string {
  return `ccj:${clientId}:${jobId}`;
}

export function clientChecklistJobPath(
  clientId: string,
  jobId: string,
): string {
  return `/admin/client-management/${clientId}/edit?checklistJob=${jobId}`;
}

export function clientChecklistJobRecipients(
  job: ClientChecklistJob,
): string[] {
  return [...new Set([job.requestedBy, ...(job.notifyUserIds ?? [])])];
}

@Injectable()
export class ClientChecklistJobNotifier {
  private readonly logger = new Logger(ClientChecklistJobNotifier.name);

  constructor(
    private readonly notificationService: NotificationService,
    private readonly mailService: MailService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /** In-app for every outcome; email only when suggestions are ready. */
  async notifyFinished(job: ClientChecklistJob): Promise<void> {
    const recipients = clientChecklistJobRecipients(job);
    const completed = job.status === ClientChecklistJobStatus.COMPLETED;
    const count = job.result?.suggestions.length ?? 0;

    await Promise.allSettled([
      this.notificationService.saveAndEmitBulkNotifications(
        recipients.map((userId) => ({
          userId,
          event: NotificatinEvent.CLIENT_CHECKLIST_READY,
          title: completed
            ? 'Checklist suggestions ready'
            : 'Checklist generation failed',
          message: completed
            ? `${count} checklist suggestion(s) from "${job.filename}" are ready to review.`
            : `Checklist suggestions from "${job.filename}" could not be generated. Open the client to try again.`,
          channel: clientChecklistJobChannel(job.clientId, job.id),
          status: NotificationStatus.UNREAD,
        })),
      ),
      completed ? this.sendReadyEmails(job, recipients) : Promise.resolve(),
    ]).then((results) => {
      for (const result of results) {
        if (result.status === 'rejected') {
          this.logger.warn(`Checklist job ${job.id} notification failed`);
        }
      }
    });
  }

  private async sendReadyEmails(
    job: ClientChecklistJob,
    recipientIds: string[],
  ): Promise<void> {
    const users = await this.userRepository.find({
      where: { id: In(recipientIds), status: UserStatus.ACTIVE },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    const baseUrl = resolveEmailBaseUrl();
    const reviewUrl = baseUrl
      ? `${baseUrl}${clientChecklistJobPath(job.clientId, job.id)}`
      : '';

    await Promise.allSettled(
      users
        .filter((user) => user.email?.trim())
        .map((user) =>
          this.mailService.sendClientChecklistReadyMail({
            to: user.email,
            recipientName:
              combineName({ names: [user.firstName, user.lastName] }) ||
              user.email,
            reviewUrl,
          }),
        ),
    );
  }
}
