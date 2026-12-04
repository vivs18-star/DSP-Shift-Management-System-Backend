import {
  DEFAULT_ORGANIZATION_NAME,
  Roles,
  SHIFT_STATUS,
} from '@common/constants';
import {
  ActionItem,
  ActionItemPriority,
  ActionItemStatus,
  ActionItemType,
  AlertType,
} from '@modules/action-item/entities/action-item.entity';
import { Announcement } from '@modules/announcement/entities/announcement.entity';
import {
  AiSuggestion,
  AiSuggestionStatus,
  AiSuggestionType,
} from '@modules/ai-assist/entities/ai-suggestion.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ChatMessage } from '@modules/chat/entities/chat-message.entity';
import {
  ChatThread,
  ThreadType,
} from '@modules/chat/entities/chat-thread.entity';
import { ChatThreadParticipant } from '@modules/chat/entities/chat-thread-participant.entity';
import { CalendarEvent } from '@modules/events/entities/event.entity';
import { EmailAlertConfig } from '@modules/notification/email-alert/entities/email-alert-config.entity';
import { EmailAlertFrequencyType } from '@modules/notification/email-alert/email-alert.types';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { SupportTicketStatus } from '@modules/support-tickets/constants/support-ticket.constants';
import { SupportTicket } from '@modules/support-tickets/entities/support-ticket.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import {
  AdminDashboardLayout,
  AdminDashboardLayoutScope,
} from '@modules/dashboard/entities/admin-dashboard-layout.entity';
import { AdminDashboardWidgetKey } from '@modules/dashboard/constants/admin-dashboard-widgets';
import { DataSource } from 'typeorm';
import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';

const DEMO_CLIENT_FIRST_NAME = 'DashboardDemo';
const DEMO_VISIT_NOTES = '[DASHBOARD_DEMO_SEED]';

function hoursAgo(hours: number): Date {
  const date = new Date();
  date.setHours(date.getHours() - hours);
  return date;
}

function daysAgo(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
}

function daysFromNow(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

function visitWindow(
  start: Date,
  durationHours: number,
): { startedAt: Date; endedAt: Date } {
  const endedAt = new Date(start.getTime() + durationHours * 60 * 60 * 1000);
  return { startedAt: start, endedAt };
}

export class DashboardDemoSeeder implements Seeder {
  name = 'DashboardDemoSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const force = process.argv.includes('--force');
    const queryRunner = dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      SeederLogger.log('Seeding dashboard demo data...');

      const organizationRepo = queryRunner.manager.getRepository(Organization);
      const userRepo = queryRunner.manager.getRepository(User);
      const patientRepo = queryRunner.manager.getRepository(Patient);
      const caregiverPatientRepo =
        queryRunner.manager.getRepository(CaregiverPatient);
      const visitRepo = queryRunner.manager.getRepository(Visit);
      const announcementRepo = queryRunner.manager.getRepository(Announcement);
      const actionItemRepo = queryRunner.manager.getRepository(ActionItem);
      const supportTicketRepo =
        queryRunner.manager.getRepository(SupportTicket);
      const calendarEventRepo =
        queryRunner.manager.getRepository(CalendarEvent);
      const emailAlertRepo =
        queryRunner.manager.getRepository(EmailAlertConfig);
      const chatThreadRepo = queryRunner.manager.getRepository(ChatThread);
      const chatParticipantRepo = queryRunner.manager.getRepository(
        ChatThreadParticipant,
      );
      const chatMessageRepo = queryRunner.manager.getRepository(ChatMessage);
      const aiSuggestionRepo = queryRunner.manager.getRepository(AiSuggestion);
      const layoutRepo =
        queryRunner.manager.getRepository(AdminDashboardLayout);

      const organization = await organizationRepo.findOne({
        where: { name: DEFAULT_ORGANIZATION_NAME },
      });

      if (!organization) {
        SeederLogger.log(
          'Default organization not found. Run base seeders first (`npm run seed:run`).',
        );
        await queryRunner.commitTransaction();
        return;
      }

      const admin = await userRepo.findOne({
        where: { email: 'admin@503cm.com' },
        relations: ['role'],
      });
      const dsp = await userRepo.findOne({
        where: { email: 'dsp@503cm.com' },
      });

      if (!admin || !dsp) {
        SeederLogger.log(
          'Admin or DSP user not found. Run base seeders first (`npm run seed:run`).',
        );
        await queryRunner.commitTransaction();
        return;
      }

      const existingMarker = await patientRepo.findOne({
        where: { orgId: organization.id, firstName: DEMO_CLIENT_FIRST_NAME },
      });

      if (existingMarker && !force) {
        SeederLogger.log(
          'Dashboard demo data already exists. Pass --force to recreate.',
        );
        await queryRunner.commitTransaction();
        return;
      }

      if (existingMarker && force) {
        SeederLogger.log('Removing previous dashboard demo data...');
        await visitRepo.delete({ notes: DEMO_VISIT_NOTES });
        await patientRepo.delete({
          orgId: organization.id,
          firstName: DEMO_CLIENT_FIRST_NAME,
        });
      }

      const clientAlpha = await patientRepo.save({
        orgId: organization.id,
        firstName: DEMO_CLIENT_FIRST_NAME,
        lastName: 'Alpha',
        phone: '5035550101',
      });

      const clientBeta = await patientRepo.save({
        orgId: organization.id,
        firstName: DEMO_CLIENT_FIRST_NAME,
        lastName: 'Beta',
        phone: '5035550102',
      });

      await caregiverPatientRepo.save([
        { clientId: clientAlpha.id, userId: dsp.id },
        { clientId: clientBeta.id, userId: dsp.id },
      ]);

      const runningStart = hoursAgo(2);
      const approvedOne = visitWindow(daysAgo(1), 4);
      const approvedTwo = visitWindow(daysAgo(3), 3);
      const completedOne = visitWindow(daysAgo(2), 2);
      const completedTwo = visitWindow(daysAgo(5), 5);
      const pendingStart = daysAgo(1);
      const pendingActivated = daysAgo(2);

      const visits = await visitRepo.save([
        visitRepo.create({
          orgId: organization.id,
          dspId: dsp.id,
          clientId: clientAlpha.id,
          startedAt: runningStart,
          endedAt: undefined,
          status: SHIFT_STATUS.RUNNING,
          draft: false,
          notes: DEMO_VISIT_NOTES,
          serviceType: 'Personal Support',
        }),
        visitRepo.create({
          orgId: organization.id,
          dspId: dsp.id,
          clientId: clientAlpha.id,
          ...approvedOne,
          status: SHIFT_STATUS.APPROVED,
          draft: false,
          notes: DEMO_VISIT_NOTES,
          serviceType: 'Personal Support',
        }),
        visitRepo.create({
          orgId: organization.id,
          dspId: dsp.id,
          clientId: clientBeta.id,
          ...approvedTwo,
          status: SHIFT_STATUS.APPROVED,
          draft: false,
          notes: DEMO_VISIT_NOTES,
          serviceType: 'Community Living',
        }),
        visitRepo.create({
          orgId: organization.id,
          dspId: dsp.id,
          clientId: clientBeta.id,
          startedAt: pendingStart,
          endedAt: undefined,
          activatedAt: new Date(pendingStart.getTime() + 45 * 60 * 1000),
          status: SHIFT_STATUS.PENDING_CLOCKIN,
          draft: false,
          notes: DEMO_VISIT_NOTES,
          serviceType: 'Personal Support',
        }),
        visitRepo.create({
          orgId: organization.id,
          dspId: dsp.id,
          clientId: clientAlpha.id,
          startedAt: pendingActivated,
          endedAt: undefined,
          activatedAt: daysAgo(1),
          status: SHIFT_STATUS.RUNNING,
          draft: false,
          notes: DEMO_VISIT_NOTES,
          serviceType: 'Personal Support',
        }),
        visitRepo.create({
          orgId: organization.id,
          dspId: dsp.id,
          clientId: clientBeta.id,
          ...completedOne,
          status: SHIFT_STATUS.COMPLETED,
          draft: false,
          notes: DEMO_VISIT_NOTES,
          serviceType: 'Community Living',
        }),
        visitRepo.create({
          orgId: organization.id,
          dspId: dsp.id,
          clientId: clientAlpha.id,
          ...completedTwo,
          status: SHIFT_STATUS.COMPLETED,
          draft: false,
          notes: DEMO_VISIT_NOTES,
          serviceType: 'Personal Support',
        }),
      ]);

      const approvedVisit = visits.find(
        (visit) => visit.status === SHIFT_STATUS.APPROVED,
      );

      if (approvedVisit) {
        await aiSuggestionRepo.save([
          {
            orgId: organization.id,
            visitId: approvedVisit.id,
            suggestionType: AiSuggestionType.CARE_PLAN_ALIGN,
            status: AiSuggestionStatus.AWAITING_REVIEW,
            suggestionText:
              'Demo: confirm medication reminder was documented in shift notes.',
            itemTypeLabel: 'Care plan alignment',
          },
          {
            orgId: organization.id,
            visitId: approvedVisit.id,
            suggestionType: AiSuggestionType.SHIFT_SUMMARY,
            status: AiSuggestionStatus.UNRESOLVED,
            suggestionText:
              'Demo: review incomplete checklist item before approving shift.',
            itemTypeLabel: 'Shift summary',
          },
        ]);
      }

      await announcementRepo.save([
        {
          orgId: organization.id,
          title: '[Demo] New dashboard widgets available',
          body: 'Admins can customize the home dashboard with billing, reports, support tickets, and more.',
          targetAllUsers: true,
          createdBy: admin.id,
        },
        {
          orgId: organization.id,
          title: '[Demo] Team meeting reminder',
          body: 'Weekly ops review is scheduled for Friday at 10 AM.',
          targetAllUsers: true,
          expiresAt: daysFromNow(14),
          createdBy: admin.id,
        },
      ]);

      await actionItemRepo.save([
        {
          orgId: organization.id,
          type: ActionItemType.ALERT,
          alertType: AlertType.MISSING_CLOCK_OUT,
          title: '[Demo] Missing clock-out review',
          details: 'A DSP shift ended without a clock-out confirmation.',
          clientId: clientAlpha.id,
          dspId: dsp.id,
          assignedToId: admin.id,
          priority: ActionItemPriority.HIGH,
          status: ActionItemStatus.PENDING,
          taskKey: 'DASHBOARD_DEMO:MISSING_CLOCK_OUT',
        },
        {
          orgId: organization.id,
          type: ActionItemType.ALERT,
          alertType: AlertType.SHIFT_DOCUMENTATION_INCOMPLETE,
          title: '[Demo] Shift documentation incomplete',
          details: 'Review shift notes before billing export.',
          clientId: clientBeta.id,
          dspId: dsp.id,
          assignedToId: admin.id,
          priority: ActionItemPriority.MEDIUM,
          status: ActionItemStatus.PENDING,
          taskKey: 'DASHBOARD_DEMO:DOC_INCOMPLETE',
        },
      ]);

      await supportTicketRepo.save([
        {
          orgId: organization.id,
          ticketNumber: 'DEMO-1001',
          status: SupportTicketStatus.OPEN,
          subject: '[Demo] EVV sync delay for Alpha client',
          description:
            'Demo ticket: billing team requested a follow-up on EVV sync timing.',
          requesterUserId: admin.id,
          createdByUserId: admin.id,
          patientId: clientAlpha.id,
          dspUserId: dsp.id,
          metadata: { dashboardDemo: true },
        },
        {
          orgId: organization.id,
          ticketNumber: 'DEMO-1002',
          status: SupportTicketStatus.OPEN,
          subject: '[Demo] Mobile app login issue',
          description: 'Demo ticket: DSP reported intermittent login failures.',
          requesterUserId: dsp.id,
          createdByUserId: admin.id,
          metadata: { dashboardDemo: true },
        },
      ]);

      await calendarEventRepo.save([
        {
          orgId: organization.id,
          title: '[Demo] Billing review',
          description: 'Weekly billing queue review with coordinators.',
          startsAt: daysFromNow(2),
          endsAt: new Date(daysFromNow(2).getTime() + 60 * 60 * 1000),
          targetAllUsers: true,
          createdBy: admin.id,
        },
        {
          orgId: organization.id,
          title: '[Demo] DSP onboarding session',
          description: 'Orientation for new direct support professionals.',
          startsAt: daysFromNow(5),
          endsAt: new Date(daysFromNow(5).getTime() + 90 * 60 * 1000),
          targetAllUsers: true,
          createdBy: admin.id,
        },
      ]);

      await emailAlertRepo.save([
        {
          orgId: organization.id,
          name: '[Demo] Weekly billing summary',
          subject: 'Weekly billing summary',
          body: 'Demo alert: approved shifts ready for export this week.',
          isActive: true,
          frequencyType: EmailAlertFrequencyType.RECURRING,
          frequencyConfig: { intervalMinutes: 10080 },
          manualRoleIds: [],
          manualUserIds: [],
          manualTagIds: [],
        },
        {
          orgId: organization.id,
          name: '[Demo] Inactive test alert',
          subject: 'Inactive alert example',
          body: 'Demo alert kept inactive for widget count contrast.',
          isActive: false,
          frequencyType: EmailAlertFrequencyType.SCHEDULED,
          frequencyConfig: {},
          manualRoleIds: [],
          manualUserIds: [],
          manualTagIds: [],
        },
      ]);

      const demoThread = await chatThreadRepo.save({
        orgId: organization.id,
        threadType: ThreadType.DIRECT,
        title: '[Demo] Coordinator follow-up',
        lastMessageAt: new Date(),
        createdBy: dsp.id,
      });

      await chatParticipantRepo.save([
        {
          threadId: demoThread.id,
          userId: admin.id,
          lastReadAt: daysAgo(2),
          createdBy: admin.id,
        },
        {
          threadId: demoThread.id,
          userId: dsp.id,
          lastReadAt: new Date(),
          createdBy: dsp.id,
        },
      ]);

      await chatMessageRepo.save({
        threadId: demoThread.id,
        senderId: dsp.id,
        body: 'Demo message: can you review the pending hours for DashboardDemo Alpha?',
        createdBy: dsp.id,
      });

      const allWidgetKeys = Object.values(AdminDashboardWidgetKey);
      const existingLayout = await layoutRepo.findOne({
        where: {
          orgId: organization.id,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: Roles.ADMIN,
        },
      });

      if (!existingLayout) {
        await layoutRepo.save({
          orgId: organization.id,
          scope: AdminDashboardLayoutScope.ORG_ROLE_DEFAULT,
          scopeKey: Roles.ADMIN,
          widgets: allWidgetKeys.map((key, index) => ({
            key,
            order: index,
          })),
          updatedBy: admin.id,
        });
        SeederLogger.log('Created admin role default dashboard layout.');
      }

      await queryRunner.commitTransaction();
      SeederLogger.log('Dashboard demo data seeded successfully!');
      SeederLogger.log(
        'Log in as admin@503cm.com / Admin@123 to view populated widgets.',
      );
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding dashboard demo data:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
