import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Workflow } from './entities/workflow.entity';
import { WorkflowStep } from './entities/workflow-step.entity';
import { WorkflowLog } from './entities/workflow-log.entity';
import { WorkflowScheduledJob } from './entities/workflow-scheduled-job.entity';
import {
  StepType,
  TargetObject,
  TriggerType,
  WorkflowStatus,
  WorkflowLogStatus,
  WorkflowScheduledJobStatus,
  WorkflowScheduleTiming,
} from './types';
import { NotificationService } from '@modules/notification/notification.service';
import {
  NotificatinEvent,
  NotificationStatus,
} from '@modules/notification/types';
import { NotificationTemplate } from '@modules/notification/notification-template/entities/notification-template.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { Group } from '@modules/group/entities/group.entity';
import { GroupMember } from '@modules/group/entities/group-member.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { Roles, UserStatus } from '@common/constants';
import { OnEvent } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { TagAssignment } from '@modules/tags/entities/tag-assignment.entity';
import { TagSubjectType } from '@modules/tags/entities/tag-subject-type.enum';
import { MailService } from '@shared/mail/mail.service';
import {
  WorkflowNotificationDeliveryLog,
  WorkflowNotificationDeliveryStatus,
} from './entities/workflow-notification-delivery-log.entity';
import {
  NotificationTemplateChannel,
  NotificationTemplateContentByChannel,
} from '@modules/notification/notification-template/notification-template.types';
import { ConfigService } from '@nestjs/config';
import { ChatThreadService } from '@modules/chat/services/chat-thread.service';
import {
  ActionItem,
  ActionItemPriority,
  ActionItemStatus,
  ActionItemType,
  AlertType,
  TaskSource,
} from '@modules/action-item/entities/action-item.entity';
import {
  FormTemplate,
  FormTemplateStatus,
  FormTemplateType,
} from '@modules/form-template/entities/form-template.entity';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { FormTemplateVersion } from '@modules/form-template/entities/form-template-version.entity';
import { resolveSendMessageRecipientUserIds as resolveSendMessageRecipients } from './send-message-recipients.util';
import {
  resolveAssignFormsRecipientUserIds,
  resolveClientAssociatedDspIds,
  getAssignToAssociatedDsps,
} from './assign-forms-recipients.util';
import { resolveWorkflowTemplate } from './utils/workflow-template-resolver';
import {
  getReminderStopConfig,
  isReminderStopConditionMet,
  normalizeTagOverrides,
  ReminderStopCondition,
  resolveTagOverride,
  type NotificationTagOverride,
} from './utils/notification-reminder.util';
import {
  canPlaceTwilioCalls,
  getTwilioConfig,
  placeTwilioCall,
  sendTwilioSms,
} from './utils/twilio.util';
import {
  buildIncompleteShiftEscalationDedupKey,
  INCOMPLETE_SHIFT_ESCALATION_TYPE,
  WORKFLOW_TASK_ACTION,
} from '@modules/action-item/constants/escalation.constants';
import {
  actionCenterNotificationChannel,
  withActionCenterDeepLink,
} from '@modules/action-item/utils/action-center-notification-deep-link.util';
import {
  buildFormAssignedNotificationMessage,
  formNotificationChannel,
  formatPersonDisplayName,
  withFormDeepLink,
} from '@modules/form-template/utils/form-notification-deep-link.util';

export interface WorkflowExecutionContext {
  visit?: Visit | Record<string, unknown>;
  user?: User | Record<string, unknown>;
  patient?: Patient | Record<string, unknown>;
  careCoordinator?: CareCoordinator | Record<string, unknown>;
  group?: Record<string, unknown>;
  previousRecord?: Record<string, unknown>;
  changedFields?: Record<string, { oldValue: unknown; newValue: unknown }>;
  assignedGroupId?: string;
  payload?: Record<string, unknown>;
}

/** Options for {@link WorkflowEngineService.executeWorkflow}. */
export type ExecuteWorkflowOptions = {
  orgId: string;
  persistLog: boolean;
  /** Append resumed execution results to an existing log instead of creating a continuation log. */
  appendToLogId?: string;
  executionId?: string | null;
  parentLogId?: string | null;
  rootLogId?: string | null;
  /** Resume execution from these step IDs instead of starting after TRIGGER. */
  startStepIds?: string[];
  /** Step IDs to skip (replay from failure); use with {@link priorStepMetaByStepId}. */
  skipStepIds?: Set<string>;
  /** For skipped steps: preserve branch halting from the prior run. */
  priorStepMetaByStepId?: Map<string, { haltBranch?: boolean }>;
};

type StepRunResult = {
  haltBranch?: boolean;
  detail?: string;
  scheduledJobId?: string;
  scheduledFor?: string;
  conditionPassed?: boolean;
  template?: unknown;
  resolved?: unknown;
};

const SCHEDULE_ACTIVATION_LEAD_MS = 5 * 60_000;
const ASSIGNED_GROUP_ASSIGNEE = 'ASSIGNED_GROUP';
const DIRECT_GROUP_ASSIGNEE = 'GROUP';
const GROUP_ASSIGNEE_PREFIX = 'GROUP:';
const UPDATABLE_WORKFLOW_FIELDS: Record<TargetObject, Set<string>> = {
  [TargetObject.VISIT]: new Set([
    'serviceType',
    'notes',
    'clientPresent',
    'followUp',
    'medicationReviewed',
    'safetyCheck',
  ]),
  [TargetObject.USER]: new Set(['firstName', 'lastName', 'assignedClientId']),
  [TargetObject.PATIENT]: new Set([
    'firstName',
    'lastName',
    'phone',
    'address',
    'status',
    'notes',
    'evvException',
    'assignedDspId',
    'assignedCareCoordinatorId',
  ]),
  [TargetObject.CARE_COORDINATOR]: new Set([
    'firstName',
    'lastName',
    'type',
    'email',
    'phone',
    'assignedClientId',
  ]),
  [TargetObject.GROUP]: new Set(['status', 'name']),
  [TargetObject.TASK]: new Set(),
  [TargetObject.ALERT]: new Set(),
  [TargetObject.FORM_TEMPLATE]: new Set(),
  [TargetObject.FORM_SUBMISSION]: new Set(),
  [TargetObject.CARE_PLAN]: new Set(),
  [TargetObject.SHIFT]: new Set(),
  [TargetObject.SHIFT_DOCUMENTATION]: new Set(),
  [TargetObject.AI_SUGGESTION]: new Set(),
};

@Injectable()
export class WorkflowEngineService {
  private readonly logger = new Logger(WorkflowEngineService.name);

  constructor(
    @InjectRepository(Workflow)
    private readonly workflowRepository: Repository<Workflow>,
    @InjectRepository(WorkflowLog)
    private readonly workflowLogRepository: Repository<WorkflowLog>,
    @InjectRepository(WorkflowScheduledJob)
    private readonly workflowScheduledJobRepository: Repository<WorkflowScheduledJob>,
    @InjectRepository(NotificationTemplate)
    private readonly notificationTemplateRepository: Repository<NotificationTemplate>,
    @InjectRepository(FormTemplate)
    private readonly formTemplateRepository: Repository<FormTemplate>,
    @InjectRepository(FormTemplateVersion)
    private readonly formTemplateVersionRepository: Repository<FormTemplateVersion>,
    @InjectRepository(FormSubmission)
    private readonly formSubmissionRepository: Repository<FormSubmission>,
    @InjectRepository(TagAssignment)
    private readonly tagAssignmentRepository: Repository<TagAssignment>,
    @InjectRepository(WorkflowNotificationDeliveryLog)
    private readonly workflowDeliveryLogRepository: Repository<WorkflowNotificationDeliveryLog>,
    @InjectRepository(ActionItem)
    private readonly actionItemRepository: Repository<ActionItem>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(CareCoordinator)
    private readonly careCoordinatorRepository: Repository<CareCoordinator>,
    @InjectRepository(Group)
    private readonly groupRepository: Repository<Group>,
    @InjectRepository(GroupMember)
    private readonly groupMemberRepository: Repository<GroupMember>,
    @InjectRepository(OrgUser)
    private readonly orgUserRepository: Repository<OrgUser>,
    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepository: Repository<CaregiverPatient>,
    @InjectRepository(CareCoordinatorPatient)
    private readonly careCoordinatorPatientRepository: Repository<CareCoordinatorPatient>,
    private readonly notificationService: NotificationService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
    private readonly chatThreadService: ChatThreadService,
  ) {}

  async evaluateEventTriggers(
    orgId: string,
    targetObject: TargetObject,
    triggerType: TriggerType,
    context: WorkflowExecutionContext,
  ): Promise<void> {
    const workflows = await this.workflowRepository.find({
      where: {
        orgId,
        status: WorkflowStatus.ACTIVE,
        targetObject,
        triggerType,
        deletedAt: IsNull(),
      },
      relations: ['steps', 'connections'],
    });

    for (const wf of workflows) {
      try {
        await this.executeWorkflow(wf, context, {
          orgId,
          persistLog: true,
        });
      } catch (e) {
        this.logger.error(`Workflow ${wf.id} failed: ${e}`);
      }
    }
  }

  async executeWorkflow(
    workflow: Workflow,
    context: WorkflowExecutionContext,
    opts: ExecuteWorkflowOptions,
  ): Promise<WorkflowLog | null> {
    await this.hydrateWorkflowContext(
      workflow.targetObject,
      context,
      opts.orgId,
    );

    const stepResults: unknown[] = [];
    let log: WorkflowLog | null = null;

    if (opts.persistLog) {
      if (opts.appendToLogId) {
        log = await this.workflowLogRepository.findOne({
          where: {
            id: opts.appendToLogId,
            workflowId: workflow.id,
            orgId: opts.orgId,
          },
        });
        if (!log) {
          throw new BadRequestException(
            'Workflow source log not found for scheduled resume',
          );
        }
        stepResults.push(
          ...(Array.isArray(log.stepResults) ? log.stepResults : []),
        );
        log.status = WorkflowLogStatus.SUCCESS;
        log.errorMessage = null;
      } else {
        log = await this.workflowLogRepository.save(
          this.workflowLogRepository.create({
            workflowId: workflow.id,
            orgId: opts.orgId,
            executionId: opts.executionId ?? null,
            parentLogId: opts.parentLogId ?? null,
            rootLogId: opts.rootLogId ?? null,
            status: WorkflowLogStatus.SUCCESS,
            triggerContext: context as unknown as Record<string, unknown>,
            stepResults: [],
          }),
        );
        log.executionId = log.executionId ?? log.id;
        log.rootLogId = log.rootLogId ?? log.id;
        log = await this.workflowLogRepository.save(log);
      }
    }

    try {
      const initialStepResultCount = stepResults.length;
      const steps = workflow.steps ?? [];
      const connections = workflow.connections ?? [];
      const triggerStep = steps.find((s) => s.type === StepType.TRIGGER);
      if (!triggerStep) {
        throw new BadRequestException('No TRIGGER step');
      }

      const outgoingByStep = new Map<
        string,
        { toStepId: string; label?: string | null }[]
      >();
      for (const connection of connections) {
        if (!outgoingByStep.has(connection.fromStepId)) {
          outgoingByStep.set(connection.fromStepId, []);
        }
        outgoingByStep.get(connection.fromStepId)!.push({
          toStepId: connection.toStepId,
          label: connection.label,
        });
      }

      const normalizeBranchLabel = (value: string | null | undefined) =>
        String(value ?? '')
          .trim()
          .toUpperCase();

      const getLinearNextStepId = (stepId: string): string | null =>
        outgoingByStep.get(stepId)?.[0]?.toStepId ?? null;

      const getConditionNextStepId = (
        stepId: string,
        conditionPassed: boolean,
      ): string | null => {
        const outgoing = outgoingByStep.get(stepId) ?? [];
        if (outgoing.length === 0) return null;
        if (outgoing.length === 1) {
          const only = outgoing[0];
          const label = normalizeBranchLabel(only.label);
          if (!label) {
            return conditionPassed ? only.toStepId : null;
          }
          return label === (conditionPassed ? 'TRUE' : 'FALSE')
            ? only.toStepId
            : null;
        }
        const desired = conditionPassed ? 'TRUE' : 'FALSE';
        return (
          outgoing.find(
            (candidate) => normalizeBranchLabel(candidate.label) === desired,
          )?.toStepId ?? null
        );
      };

      const stepMap = new Map(steps.map((step) => [step.id, step]));
      const visited = new Set<string>();
      let currentStepId: string | null =
        opts.startStepIds && opts.startStepIds.length > 0
          ? opts.startStepIds[0]
          : getLinearNextStepId(triggerStep.id);

      while (currentStepId) {
        if (visited.has(currentStepId)) break;
        visited.add(currentStepId);

        const step = stepMap.get(currentStepId);
        if (!step) break;

        if (opts.skipStepIds?.has(currentStepId)) {
          const prior = opts.priorStepMetaByStepId?.get(currentStepId);
          const haltBranch = prior?.haltBranch === true;
          stepResults.push({
            stepId: currentStepId,
            type: step.type,
            label: step.label,
            skipped: true,
            detail: 'previously completed',
            ...(haltBranch ? { haltBranch: true } : {}),
          });
          if (haltBranch) break;
          currentStepId =
            step.type === StepType.CONDITION
              ? getConditionNextStepId(step.id, true)
              : getLinearNextStepId(step.id);
          continue;
        }

        const result = await this.runStep(
          step,
          workflow,
          context,
          opts,
          log?.id ?? null,
        );

        let haltBranch = result.haltBranch === true;
        let nextStepId: string | null = null;
        if (!haltBranch) {
          if (step.type === StepType.CONDITION) {
            const conditionPassed = result.conditionPassed === true;
            nextStepId = getConditionNextStepId(step.id, conditionPassed);
            if (!nextStepId && !conditionPassed) {
              haltBranch = true;
            }
          } else {
            nextStepId = getLinearNextStepId(step.id);
          }
        }

        stepResults.push({
          stepId: currentStepId,
          type: step.type,
          label: step.label,
          ...result,
          ...(haltBranch ? { haltBranch: true } : {}),
        });

        if (haltBranch) break;
        currentStepId = nextStepId;
      }

      if (log) {
        log.stepResults = stepResults;
        const scheduled = stepResults
          .slice(initialStepResultCount)
          .some(
            (result) =>
              result &&
              typeof result === 'object' &&
              (result as { type?: unknown; haltBranch?: unknown }).type ===
                StepType.SCHEDULE &&
              (result as { haltBranch?: unknown }).haltBranch === true &&
              Boolean(
                (result as { scheduledFor?: unknown; scheduledJobId?: unknown })
                  .scheduledFor ||
                (result as { scheduledFor?: unknown; scheduledJobId?: unknown })
                  .scheduledJobId,
              ),
          );
        log.status = scheduled
          ? WorkflowLogStatus.SCHEDULED
          : WorkflowLogStatus.SUCCESS;
        log.completedAt = scheduled ? null : new Date();
        await this.workflowLogRepository.save(log);
      }
      return log;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (log) {
        log.status = WorkflowLogStatus.FAILED;
        log.errorMessage = message;
        log.stepResults = stepResults;
        log.completedAt = new Date();
        await this.workflowLogRepository.save(log);
      }
      throw err;
    }
  }

  private async runStep(
    step: WorkflowStep,
    workflow: Workflow,
    context: WorkflowExecutionContext,
    opts: ExecuteWorkflowOptions,
    sourceLogId: string | null,
  ): Promise<StepRunResult> {
    const props = step.properties ?? {};

    switch (step.type) {
      case StepType.TRIGGER:
        return {};
      case StepType.CONDITION: {
        const ok = await this.evaluateCondition(
          workflow.targetObject,
          workflow.triggerType,
          props,
          context,
        );
        return { detail: ok ? 'pass' : 'fail', conditionPassed: ok };
      }
      case StepType.UPDATE_RECORD: {
        return this.runUpdateRecord(
          workflow.targetObject,
          props,
          context,
          workflow.orgId,
        );
      }
      case StepType.CREATE_NOTIFICATION: {
        return this.runCreateNotification(
          workflow.id,
          workflow.orgId,
          workflow.targetObject,
          props,
          context,
        );
      }
      case StepType.CREATE_ACTION_ITEM:
      case StepType.CREATE_TASK: {
        return this.runCreateActionItem(
          workflow.orgId,
          workflow.targetObject,
          props,
          context,
          opts,
          workflow.id,
          workflow.createdBy,
        );
      }
      case StepType.SEND_MESSAGE: {
        return this.runSendMessage(
          workflow,
          workflow.targetObject,
          props,
          context,
        );
      }
      case StepType.ASSIGN_GROUP: {
        return this.runAssignGroup(workflow.orgId, props, context);
      }
      case StepType.ASSIGN_FORMS: {
        return this.runAssignForms(
          workflow.orgId,
          workflow.targetObject,
          workflow.triggerType,
          props,
          context,
        );
      }
      case StepType.SCHEDULE:
        return this.scheduleWorkflowStep(
          step,
          workflow,
          context,
          opts,
          sourceLogId,
        );
      default: {
        const t = (step as { type: string }).type;
        this.logger.warn(`Unknown step type "${t}" — halting branch`);
        return { haltBranch: true, detail: `unknown step type: ${t}` };
      }
    }
  }

  getNextStepIds(workflow: Workflow, stepId: string): string[] {
    return (workflow.connections ?? [])
      .filter((c) => c.fromStepId === stepId)
      .map((c) => c.toStepId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  }

  private async scheduleWorkflowStep(
    step: WorkflowStep,
    workflow: Workflow,
    context: WorkflowExecutionContext,
    opts: ExecuteWorkflowOptions,
    sourceLogId: string | null,
  ): Promise<StepRunResult> {
    if (!opts.persistLog) {
      return {
        haltBranch: true,
        detail: 'schedule skipped because execution is not persisted',
      };
    }

    const props = step.properties ?? {};
    const timing = this.getScheduleTiming(props);
    const runAt = this.getScheduleRunAt(timing, props);
    const repeatUntilResolved = props.repeatUntilResolved === true;
    const tagOverride = repeatUntilResolved
      ? await this.resolveSubjectTagOverride(
          opts.orgId,
          workflow.targetObject,
          context,
          props.tagOverrides,
        )
      : null;
    const repeatIntervalMinutes = Number(
      tagOverride?.repeatIntervalMinutes ?? props.repeatIntervalMinutes,
    );
    const stopConfig = getReminderStopConfig(props);
    const maxAttempts =
      stopConfig.stopCondition === ReminderStopCondition.AFTER_N_TIMES &&
      stopConfig.stopAfterCount
        ? stopConfig.stopAfterCount
        : Number(props.maxAttempts);

    const job = await this.workflowScheduledJobRepository.save(
      this.workflowScheduledJobRepository.create({
        workflowId: workflow.id,
        orgId: opts.orgId,
        scheduleStepId: step.id,
        sourceLogId,
        scheduleTiming: timing,
        runAt,
        status: WorkflowScheduledJobStatus.PENDING,
        triggerContext: context as unknown as Record<string, unknown>,
        repeatUntilResolved,
        repeatIntervalMinutes:
          repeatUntilResolved && repeatIntervalMinutes > 0
            ? repeatIntervalMinutes
            : null,
        maxAttempts:
          repeatUntilResolved && maxAttempts > 0 ? maxAttempts : null,
        quietHoursStart:
          this.toDisplayString(props.quietHoursStart, '') || null,
        quietHoursEnd: this.toDisplayString(props.quietHoursEnd, '') || null,
        repeatKey: repeatUntilResolved
          ? `${workflow.id}:${step.id}:${sourceLogId ?? 'root'}`
          : null,
      }),
    );

    return {
      haltBranch: true,
      detail: `scheduled for ${runAt.toISOString()}`,
      scheduledJobId: job.id,
      scheduledFor: runAt.toISOString(),
    };
  }

  private getScheduleTiming(
    props: Record<string, unknown>,
  ): WorkflowScheduleTiming {
    const timing =
      typeof props.timing === 'string'
        ? props.timing
        : WorkflowScheduleTiming.DELAY;
    if (timing === 'delay') {
      return WorkflowScheduleTiming.DELAY;
    }
    if (timing === 'specific_time') {
      return WorkflowScheduleTiming.SPECIFIC_TIME;
    }
    throw new BadRequestException(
      'Schedule step supports only delay or specific time',
    );
  }

  private getScheduleRunAt(
    timing: WorkflowScheduleTiming,
    props: Record<string, unknown>,
  ): Date {
    if (timing === WorkflowScheduleTiming.SPECIFIC_TIME) {
      const executeAt =
        typeof props.executeAt === 'string' ? props.executeAt.trim() : '';
      const runAt = new Date(executeAt);
      if (!executeAt || Number.isNaN(runAt.getTime())) {
        throw new BadRequestException(
          'Schedule step requires a valid execution time',
        );
      }
      if (runAt.getTime() <= Date.now()) {
        throw new BadRequestException(
          'Schedule execution time must be in the future',
        );
      }
      if (runAt.getTime() < Date.now() + SCHEDULE_ACTIVATION_LEAD_MS) {
        throw new BadRequestException(
          'Schedule execution time must be at least 5 minutes after activation',
        );
      }
      return runAt;
    }

    const delayMs = this.parseDelayDuration(
      typeof props.delayDuration === 'string' ? props.delayDuration : '',
    );
    if (delayMs < SCHEDULE_ACTIVATION_LEAD_MS) {
      throw new BadRequestException(
        'Schedule delay must be at least 5 minutes',
      );
    }
    return new Date(Date.now() + delayMs);
  }

  private parseDelayDuration(raw: string): number {
    const input = raw.trim().toLowerCase();
    if (!input) {
      throw new BadRequestException('Schedule step requires a delay duration');
    }

    const unitMs: Record<string, number> = {
      ms: 1,
      millisecond: 1,
      milliseconds: 1,
      s: 1000,
      sec: 1000,
      secs: 1000,
      second: 1000,
      seconds: 1000,
      m: 60_000,
      min: 60_000,
      mins: 60_000,
      minute: 60_000,
      minutes: 60_000,
      h: 3_600_000,
      hr: 3_600_000,
      hrs: 3_600_000,
      hour: 3_600_000,
      hours: 3_600_000,
      d: 86_400_000,
      day: 86_400_000,
      days: 86_400_000,
    };

    const matches = [
      ...input.matchAll(
        /(\d+(?:\.\d+)?)\s*(milliseconds?|millisecond|ms|seconds?|second|secs?|sec|s|minutes?|minute|mins?|min|m|hours?|hour|hrs?|hr|h|days?|day|d)\b/g,
      ),
    ];

    if (matches.length === 0 && /^\d+(?:\.\d+)?$/.test(input)) {
      const minutes = Number(input);
      if (minutes > 0) return minutes * unitMs.minute;
    }

    const total = matches.reduce((sum, match) => {
      const amount = Number(match[1]);
      const unit = match[2];
      const ms = unitMs[unit];
      return Number.isFinite(amount) && ms ? sum + amount * ms : sum;
    }, 0);

    if (total <= 0) {
      throw new BadRequestException(
        'Schedule delay must be a positive duration, e.g. "30 minutes"',
      );
    }

    return total;
  }

  private toDisplayString(value: unknown, fallback = ''): string {
    if (value === null || value === undefined) return fallback;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return String(value);
    }
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object') return JSON.stringify(value);
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'function')
      return value.name ? `function ${value.name}` : 'function';
    if (typeof value === 'symbol') {
      return value.toString();
    }
    return String(Object.prototype.toString.call(value));
  }

  private getSubject(
    targetObject: TargetObject,
    context: WorkflowExecutionContext,
  ): Record<string, unknown> | null {
    let subject: Record<string, unknown> | null = null;
    switch (targetObject) {
      case TargetObject.VISIT:
        subject = (context.visit as Record<string, unknown>) ?? null;
        break;
      case TargetObject.USER:
        subject = (context.user as Record<string, unknown>) ?? null;
        break;
      case TargetObject.PATIENT:
        subject = (context.patient as Record<string, unknown>) ?? null;
        break;
      case TargetObject.CARE_COORDINATOR:
        subject = (context.careCoordinator as Record<string, unknown>) ?? null;
        break;
      case TargetObject.GROUP:
        subject = context.group ?? null;
        break;
      case TargetObject.FORM_TEMPLATE:
      case TargetObject.FORM_SUBMISSION:
      case TargetObject.CARE_PLAN:
      case TargetObject.AI_SUGGESTION:
        subject = (context.payload as Record<string, unknown>) ?? null;
        break;
      case TargetObject.SHIFT:
      case TargetObject.SHIFT_DOCUMENTATION:
        subject = (context.visit as Record<string, unknown>) ?? null;
        break;
      case TargetObject.TASK:
      case TargetObject.ALERT:
        subject = null;
        break;
      default:
        subject = null;
    }

    if (
      subject &&
      (targetObject === TargetObject.SHIFT_DOCUMENTATION ||
        targetObject === TargetObject.SHIFT ||
        targetObject === TargetObject.VISIT)
    ) {
      return this.enrichVisitSubject(subject);
    }
    return subject;
  }

  private enrichVisitSubject(
    subject: Record<string, unknown>,
  ): Record<string, unknown> {
    const incompleteAt =
      subject.documentationIncompleteAt ??
      subject.documentation_incomplete_at ??
      null;
    const daysIncomplete = this.computeDaysIncomplete(incompleteAt);
    return {
      ...subject,
      daysIncomplete,
      documentationStatus:
        subject.documentationStatus ?? subject.documentation_status ?? null,
    };
  }

  private computeDaysIncomplete(incompleteAt: unknown): number {
    if (!incompleteAt) return 0;
    const date =
      incompleteAt instanceof Date
        ? incompleteAt
        : new Date(this.toDisplayString(incompleteAt, ''));
    const time = date.getTime();
    if (Number.isNaN(time)) return 0;
    return Math.max(0, Math.floor((Date.now() - time) / (24 * 60 * 60 * 1000)));
  }

  private async hydrateWorkflowContext(
    targetObject: TargetObject,
    context: WorkflowExecutionContext,
    orgId: string,
  ): Promise<void> {
    if (
      targetObject !== TargetObject.SHIFT_DOCUMENTATION &&
      targetObject !== TargetObject.SHIFT &&
      targetObject !== TargetObject.VISIT
    ) {
      return;
    }

    const visitRef = this.toPlainContextRecord(context.visit);
    const visitId =
      this.getRecordString(visitRef, ['id', 'visitId']) ??
      this.getRecordString(this.toPlainContextRecord(context.payload), [
        'visitId',
      ]);
    if (!visitId) return;

    const visit = await this.visitRepository.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) return;

    context.visit = visit;
    if (!context.patient && visit.clientId) {
      const patient = await this.patientRepository.findOne({
        where: { id: visit.clientId, orgId },
      });
      if (patient) context.patient = patient;
    }
  }

  private toPlainContextRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
  }

  private getRecordString(
    record: Record<string, unknown>,
    keys: string[],
  ): string | null {
    for (const key of keys) {
      const value = record[key];
      if (typeof value !== 'string') continue;
      const trimmed = value.trim();
      if (trimmed) return trimmed;
    }
    return null;
  }

  private extractDirectGroupAssigneeId(
    assigneeRaw: string,
    props?: Record<string, unknown>,
  ): string | null {
    const normalized = assigneeRaw.trim();
    if (normalized.toUpperCase().startsWith(GROUP_ASSIGNEE_PREFIX)) {
      const groupId = normalized.slice(GROUP_ASSIGNEE_PREFIX.length).trim();
      return groupId || null;
    }
    if (normalized.toUpperCase() !== DIRECT_GROUP_ASSIGNEE) return null;
    const groupId =
      typeof props?.assigneeGroupId === 'string'
        ? props.assigneeGroupId.trim()
        : '';
    return groupId || null;
  }

  private resolveActionItemRelatedRefs(
    targetObject: TargetObject,
    context: WorkflowExecutionContext,
  ): { visitId: string | null; clientId: string | null; dspId: string | null } {
    const visit = this.toPlainContextRecord(context.visit);
    const user = this.toPlainContextRecord(context.user);
    const patient = this.toPlainContextRecord(context.patient);
    const careCoordinator = this.toPlainContextRecord(context.careCoordinator);
    const payload = this.toPlainContextRecord(context.payload);

    const visitId =
      this.getRecordString(visit, ['id']) ??
      this.getRecordString(payload, ['visitId']) ??
      null;
    let clientId =
      this.getRecordString(visit, ['clientId']) ??
      this.getRecordString(payload, ['clientId']) ??
      null;
    let dspId =
      this.getRecordString(visit, ['dspId']) ??
      this.getRecordString(payload, ['dspId']) ??
      null;

    if (targetObject === TargetObject.PATIENT) {
      clientId =
        clientId ??
        this.getRecordString(patient, ['id']) ??
        this.getRecordString(payload, ['patientId', 'id']);
      dspId =
        dspId ??
        this.getRecordString(patient, ['assignedDspId', 'assignedDSPId']) ??
        this.getRecordString(payload, ['assignedDspId', 'assignedDSPId']);
    } else if (targetObject === TargetObject.USER) {
      clientId =
        clientId ??
        this.getRecordString(user, ['assignedClientId']) ??
        this.getRecordString(payload, ['assignedClientId']);
      dspId =
        dspId ??
        this.getRecordString(user, ['id']) ??
        this.getRecordString(payload, ['userId', 'id']);
    } else if (targetObject === TargetObject.CARE_COORDINATOR) {
      clientId =
        clientId ??
        this.getRecordString(careCoordinator, ['assignedClientId']) ??
        this.getRecordString(payload, ['assignedClientId']);
    }

    return { visitId, clientId, dspId };
  }

  private buildTemplateContext(
    targetObject: TargetObject,
    context: WorkflowExecutionContext,
  ): Record<string, unknown> {
    const visit = this.enrichVisitSubject(
      this.toPlainContextRecord(context.visit),
    );
    const user = this.toPlainContextRecord(context.user);
    const client = this.toPlainContextRecord(context.patient);
    const careCoordinator = this.toPlainContextRecord(context.careCoordinator);
    const group = this.toPlainContextRecord(context.group);
    const payload = this.toPlainContextRecord(context.payload);
    const previousRecord = this.toPlainContextRecord(context.previousRecord);
    const changedFields = this.toPlainContextRecord(context.changedFields);

    const shiftContext: Record<string, unknown> = {
      ...visit,
      ...payload,
      startTime: payload.startedAt ?? visit.startedAt ?? visit.scheduledStartAt,
      endTime: payload.endedAt ?? visit.endedAt ?? visit.scheduledEndAt,
    };
    const templateContext: Record<string, unknown> = {
      visit,
      shift: shiftContext,
      user,
      client: {
        ...client,
        assignedDSP:
          client.assignedDSP ??
          client.assignedDspName ??
          client.assignedDspFullName ??
          null,
      },
      careCoordinator,
      group,
      template: {
        ...payload,
        templateName: payload.templateName ?? payload.templateType ?? '',
      },
      submission: {
        ...payload,
        formName:
          payload.formName ?? payload.templateName ?? payload.templateType,
        submittedAt:
          payload.submittedAt ?? payload.createdAt ?? payload.updatedAt,
        submittedBy:
          payload.submittedBy ??
          payload.submittedByName ??
          payload.submitterName,
      },
      carePlan: payload,
      documentation: {
        ...payload,
        ...visit,
        documentationStatus: visit.documentationStatus,
        daysIncomplete: visit.daysIncomplete,
      },
      suggestion: payload,
      payload,
      previousRecord,
      changedFields,
    };

    const subject = this.getSubject(targetObject, context);
    if (subject) {
      Object.assign(templateContext, subject);
    }
    return templateContext;
  }

  private async evaluateCondition(
    targetObject: TargetObject,
    triggerType: TriggerType,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
  ): Promise<boolean> {
    const field = props.field as string;
    const op = props.operator as string;
    const expected = props.value;
    const subject = this.getSubject(targetObject, context);
    if (!subject || !field) return false;
    if (
      triggerType === TriggerType.FIELD_UPDATE &&
      context.changedFields &&
      !Object.prototype.hasOwnProperty.call(context.changedFields, field)
    ) {
      return false;
    }

    const relationshipResult = await this.evaluateRelationshipCondition(
      targetObject,
      field,
      op,
      expected,
      subject,
    );
    if (relationshipResult !== null) return relationshipResult;
    const tagResult = await this.evaluateTagCondition(
      targetObject,
      field,
      op,
      expected,
      subject,
    );
    if (tagResult !== null) return tagResult;
    if (this.isAssignmentUpdateField(targetObject, field)) return false;

    const actual = subject[field];
    const isEmpty = (v: unknown) =>
      v === null ||
      v === undefined ||
      v === '' ||
      (Array.isArray(v) && v.length === 0);
    const actualArray = Array.isArray(actual)
      ? actual
          .filter(
            (value) => value !== null && value !== undefined && value !== '',
          )
          .map((value) => String(value))
      : null;
    const toTime = (value: unknown): number | null => {
      if (value === null || value === undefined || value === '') return null;
      const date =
        value instanceof Date
          ? value
          : new Date(this.toDisplayString(value, ''));
      const time = date.getTime();
      return Number.isNaN(time) ? null : time;
    };

    switch (op) {
      case 'equals':
        if (actualArray) return actualArray.includes(String(expected));
        return String(actual) === String(expected);
      case 'not_equals':
        if (actualArray) return !actualArray.includes(String(expected));
        return String(actual) !== String(expected);
      case 'contains':
        if (actualArray) return actualArray.includes(String(expected));
        return String(actual).includes(String(expected));
      case 'greater_than':
        return Number(actual) > Number(expected);
      case 'less_than':
        return Number(actual) < Number(expected);
      case 'before': {
        const actualTime = toTime(actual);
        const expectedTime = toTime(expected);
        return actualTime !== null && expectedTime !== null
          ? actualTime < expectedTime
          : false;
      }
      case 'after': {
        const actualTime = toTime(actual);
        const expectedTime = toTime(expected);
        return actualTime !== null && expectedTime !== null
          ? actualTime > expectedTime
          : false;
      }
      case 'is_empty':
        return isEmpty(actual);
      case 'is_not_empty':
        return !isEmpty(actual);
      default:
        return false;
    }
  }

  private async evaluateTagCondition(
    targetObject: TargetObject,
    field: string,
    op: string,
    expected: unknown,
    subject: Record<string, unknown>,
  ): Promise<boolean | null> {
    if (field !== 'tagId') return null;
    if (op !== 'equals' && op !== 'not_equals') return false;
    if (typeof expected !== 'string' || !expected) return false;
    if (typeof subject.id !== 'string') return false;

    const subjectTypeMap: Partial<Record<TargetObject, TagSubjectType>> = {
      [TargetObject.USER]: TagSubjectType.USER,
      [TargetObject.PATIENT]: TagSubjectType.PATIENT,
      [TargetObject.CARE_COORDINATOR]: TagSubjectType.CARE_COORDINATOR,
    };
    const subjectType = subjectTypeMap[targetObject];
    if (!subjectType) return false;

    const exists =
      (await this.tagAssignmentRepository.count({
        where: {
          tagId: expected,
          subjectType,
          subjectId: subject.id,
          deletedAt: IsNull(),
        },
      })) > 0;
    return op === 'not_equals' ? !exists : exists;
  }

  private async evaluateRelationshipCondition(
    targetObject: TargetObject,
    field: string,
    op: string,
    expected: unknown,
    subject: Record<string, unknown>,
  ): Promise<boolean | null> {
    const supportsSpecificRecord = op === 'equals' || op === 'not_equals';
    const supportsAnyRecord = op === 'is_empty' || op === 'is_not_empty';
    if (!supportsSpecificRecord && !supportsAnyRecord) return null;
    if (typeof subject.id !== 'string') return null;
    if (
      supportsSpecificRecord &&
      (typeof expected !== 'string' || expected.length === 0)
    ) {
      return null;
    }

    if (Object.prototype.hasOwnProperty.call(subject, field)) {
      const raw = subject[field];
      const values = (Array.isArray(raw) ? raw : [raw])
        .filter(
          (value) => value !== null && value !== undefined && value !== '',
        )
        .map((value) => String(value));
      const exists = supportsSpecificRecord
        ? values.includes(String(expected))
        : values.length > 0;
      if (op === 'is_empty') return !exists;
      if (op === 'is_not_empty') return exists;
      return op === 'not_equals' ? !exists : exists;
    }

    let exists: boolean | null = null;

    if (targetObject === TargetObject.USER && field === 'assignedClientId') {
      exists =
        (await this.caregiverPatientRepository.count({
          where: {
            userId: subject.id,
            ...(supportsSpecificRecord ? { clientId: expected as string } : {}),
            deletedAt: IsNull(),
          },
        })) > 0;
    } else if (
      targetObject === TargetObject.PATIENT &&
      field === 'assignedDspId'
    ) {
      exists =
        (await this.caregiverPatientRepository.count({
          where: {
            clientId: subject.id,
            ...(supportsSpecificRecord ? { userId: expected as string } : {}),
            deletedAt: IsNull(),
          },
        })) > 0;
    } else if (
      targetObject === TargetObject.PATIENT &&
      field === 'assignedCareCoordinatorId'
    ) {
      exists =
        (await this.careCoordinatorPatientRepository.count({
          where: {
            patientId: subject.id,
            ...(supportsSpecificRecord
              ? { careCoordinatorId: expected as string }
              : {}),
            deletedAt: IsNull(),
          },
        })) > 0;
    } else if (
      targetObject === TargetObject.CARE_COORDINATOR &&
      field === 'assignedClientId'
    ) {
      exists =
        (await this.careCoordinatorPatientRepository.count({
          where: {
            careCoordinatorId: subject.id,
            ...(supportsSpecificRecord
              ? { patientId: expected as string }
              : {}),
            deletedAt: IsNull(),
          },
        })) > 0;
    }

    if (exists === null) return null;
    if (op === 'is_empty') return !exists;
    if (op === 'is_not_empty') return exists;
    return op === 'not_equals' ? !exists : exists;
  }

  private async runUpdateRecord(
    targetObject: TargetObject,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
    orgId: string,
  ): Promise<StepRunResult> {
    const field = props.field as string;
    const value = props.value;
    if (!field) return {};
    if (!UPDATABLE_WORKFLOW_FIELDS[targetObject]?.has(field)) {
      this.logger.warn(
        `runUpdateRecord: field ${field} is not allowed for target ${targetObject}`,
      );
      return { detail: `skipped: field ${field} is not allowed` };
    }

    if (this.isAssignmentUpdateField(targetObject, field)) {
      return this.runAssignmentUpdateRecord(
        targetObject,
        field,
        props,
        context,
        orgId,
      );
    }

    const patch = { [field]: value } as Record<string, unknown>;

    if (
      targetObject === TargetObject.VISIT &&
      context.visit &&
      typeof (context.visit as Visit).id === 'string'
    ) {
      await this.visitRepository.update(
        { id: (context.visit as Visit).id },
        patch,
      );
      return {};
    }
    if (
      targetObject === TargetObject.USER &&
      context.user &&
      typeof (context.user as User).id === 'string'
    ) {
      await this.userRepository.update(
        { id: (context.user as User).id },
        patch,
      );
      return {};
    }
    if (
      targetObject === TargetObject.PATIENT &&
      context.patient &&
      typeof (context.patient as Patient).id === 'string'
    ) {
      await this.patientRepository.update(
        { id: (context.patient as Patient).id },
        patch,
      );
      return {};
    }
    if (
      targetObject === TargetObject.CARE_COORDINATOR &&
      context.careCoordinator &&
      typeof (context.careCoordinator as CareCoordinator).id === 'string'
    ) {
      await this.careCoordinatorRepository.update(
        { id: (context.careCoordinator as CareCoordinator).id },
        patch,
      );
      return {};
    }
    if (
      targetObject === TargetObject.GROUP &&
      context.group &&
      typeof context.group.id === 'string'
    ) {
      await this.groupRepository.update({ id: context.group.id }, patch);
      return {};
    }
    this.logger.warn(`runUpdateRecord: no handler for target ${targetObject}`);
    return { detail: `skipped: no update handler for ${targetObject}` };
  }

  private isAssignmentUpdateField(
    targetObject: TargetObject,
    field: string,
  ): boolean {
    if (targetObject === TargetObject.USER) return field === 'assignedClientId';
    if (targetObject === TargetObject.PATIENT) {
      return field === 'assignedDspId' || field === 'assignedCareCoordinatorId';
    }
    if (targetObject === TargetObject.CARE_COORDINATOR) {
      return field === 'assignedClientId';
    }
    return false;
  }

  private async isActiveDsp(orgId: string, userId: string): Promise<boolean> {
    const count = await this.orgUserRepository
      .createQueryBuilder('ou')
      .innerJoin('ou.user', 'u')
      .innerJoin('u.role', 'r')
      .where('ou.orgId = :orgId', { orgId })
      .andWhere('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere('u.status = :status', { status: UserStatus.ACTIVE })
      .andWhere('r.slug = :role', { role: Roles.DSP })
      .getCount();
    return count > 0;
  }

  private async patientExistsInOrg(
    orgId: string,
    patientId: string,
  ): Promise<boolean> {
    const count = await this.patientRepository.count({
      where: { id: patientId, orgId, deletedAt: IsNull() },
    });
    return count > 0;
  }

  private async careCoordinatorExistsInOrg(
    orgId: string,
    careCoordinatorId: string,
  ): Promise<boolean> {
    const count = await this.careCoordinatorRepository.count({
      where: { id: careCoordinatorId, orgId, deletedAt: IsNull() },
    });
    return count > 0;
  }

  private async ensureCaregiverPatientLink(
    userId: string,
    clientId: string,
  ): Promise<void> {
    const exists = await this.caregiverPatientRepository.findOne({
      where: { userId, clientId, deletedAt: IsNull() },
    });
    if (exists) return;
    await this.caregiverPatientRepository.save(
      this.caregiverPatientRepository.create({ userId, clientId }),
    );
  }

  private async ensureCareCoordinatorPatientLink(
    careCoordinatorId: string,
    patientId: string,
  ): Promise<void> {
    const exists = await this.careCoordinatorPatientRepository.findOne({
      where: { careCoordinatorId, patientId, deletedAt: IsNull() },
    });
    if (exists) return;
    await this.careCoordinatorPatientRepository.save(
      this.careCoordinatorPatientRepository.create({
        careCoordinatorId,
        patientId,
      }),
    );
  }

  private async replaceCareCoordinatorForPatient(
    careCoordinatorId: string,
    patientId: string,
  ): Promise<void> {
    const current = await this.careCoordinatorPatientRepository.findOne({
      where: { careCoordinatorId, patientId, deletedAt: IsNull() },
    });
    if (current) return;

    await this.careCoordinatorPatientRepository
      .createQueryBuilder()
      .update(CareCoordinatorPatient)
      .set({ deletedAt: new Date(), deletedBy: null })
      .where('patient_id = :patientId', { patientId })
      .andWhere('deleted_at IS NULL')
      .execute();
    await this.ensureCareCoordinatorPatientLink(careCoordinatorId, patientId);
  }

  private async runAssignmentUpdateRecord(
    targetObject: TargetObject,
    field: string,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
    orgId: string,
  ): Promise<StepRunResult> {
    const relatedId = this.toDisplayString(props.value, '');
    if (!relatedId) return { detail: 'skipped: no related record selected' };

    if (
      targetObject === TargetObject.USER &&
      field === 'assignedClientId' &&
      context.user &&
      typeof (context.user as User).id === 'string'
    ) {
      const userId = (context.user as User).id;
      if (!(await this.patientExistsInOrg(orgId, relatedId))) {
        this.logger.warn(
          `runUpdateRecord: Client ${relatedId} is not available for assignment`,
        );
        return { detail: 'skipped: selected Client is not available' };
      }
      await this.ensureCaregiverPatientLink(userId, relatedId);
      return {};
    }

    if (
      targetObject === TargetObject.PATIENT &&
      context.patient &&
      typeof (context.patient as Patient).id === 'string'
    ) {
      const patientId = (context.patient as Patient).id;
      if (field === 'assignedDspId') {
        if (!(await this.isActiveDsp(orgId, relatedId))) {
          this.logger.warn(`runUpdateRecord: DSP ${relatedId} is not active`);
          return { detail: 'skipped: selected DSP is not active' };
        }
        await this.ensureCaregiverPatientLink(relatedId, patientId);
        return {};
      }

      if (field === 'assignedCareCoordinatorId') {
        if (!(await this.careCoordinatorExistsInOrg(orgId, relatedId))) {
          this.logger.warn(
            `runUpdateRecord: Care Coordinator ${relatedId} is not available for assignment`,
          );
          return {
            detail: 'skipped: selected Care Coordinator is not available',
          };
        }
        await this.replaceCareCoordinatorForPatient(relatedId, patientId);
        return {};
      }
    }

    if (
      targetObject === TargetObject.CARE_COORDINATOR &&
      field === 'assignedClientId' &&
      context.careCoordinator &&
      typeof (context.careCoordinator as CareCoordinator).id === 'string'
    ) {
      const careCoordinatorId = (context.careCoordinator as CareCoordinator).id;
      if (!(await this.patientExistsInOrg(orgId, relatedId))) {
        this.logger.warn(
          `runUpdateRecord: Client ${relatedId} is not available for assignment`,
        );
        return { detail: 'skipped: selected Client is not available' };
      }
      await this.replaceCareCoordinatorForPatient(careCoordinatorId, relatedId);
      return {};
    }

    this.logger.warn(
      `runUpdateRecord: no assignment handler for ${targetObject}/${field}`,
    );
    return { detail: `skipped: no assignment handler for ${targetObject}` };
  }

  private normalizeAssigneeUserIds(props: Record<string, unknown>): string[] {
    const raw = props.assigneeUserIds;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (x): x is string => typeof x === 'string' && x.length > 0,
    );
  }

  /**
   * SEND_MESSAGE sender: always workflows.created_by (no updatedBy / org-admin fallback).
   * Super Admins are platform-wide and usually lack org_users rows; they still send as themselves.
   */
  private async resolveWorkflowSenderUserId(
    orgId: string,
    workflow: Workflow,
  ): Promise<string | null> {
    const createdBy = workflow.createdBy;
    if (!createdBy) return null;

    const user = await this.userRepository.findOne({
      where: { id: createdBy, deletedAt: IsNull() },
      relations: ['role'],
    });
    if (!user?.role?.slug) return null;

    if (user.role.slug === (Roles.SUPERADMIN as string)) {
      return createdBy;
    }

    const exists = await this.userExistsInOrg(orgId, createdBy);
    return exists ? createdBy : null;
  }

  private async resolveSendMessageRecipientUserIds(
    orgId: string,
    props: Record<string, unknown>,
  ): Promise<string[]> {
    return resolveSendMessageRecipients(this.orgUserRepository, orgId, props);
  }

  /** Delivers SEND_MESSAGE as workflow creator; see resolveWorkflowSenderUserId. */
  private async runSendMessage(
    workflow: Workflow,
    targetObject: TargetObject,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
  ): Promise<StepRunResult> {
    const templateContext = this.buildTemplateContext(targetObject, context);
    const rawMessage = this.toDisplayString(props.message, '').trim();
    const message = this.renderTemplateValue(rawMessage, templateContext);
    if (!message) {
      return { detail: 'skipped: message missing' };
    }

    const senderUserId = await this.resolveWorkflowSenderUserId(
      workflow.orgId,
      workflow,
    );
    if (!senderUserId) {
      this.logger.warn('runSendMessage: no workflow sender user resolved');
      return { detail: 'skipped: no sender user available' };
    }

    const recipientIds = await this.resolveSendMessageRecipientUserIds(
      workflow.orgId,
      props,
    );
    const participants = recipientIds.filter((id) => id !== senderUserId);
    if (participants.length === 0) {
      this.logger.warn('runSendMessage: no recipients resolved');
      return { detail: 'skipped: no recipients resolved' };
    }

    const rawConversationName = this.toDisplayString(
      props.conversationName,
      '',
    ).trim();
    const conversationName = this.renderTemplateValue(
      rawConversationName,
      templateContext,
    );
    const title = conversationName || workflow.name;

    try {
      const result = await this.chatThreadService.createFromWorkflow({
        orgId: workflow.orgId,
        senderUserId,
        participantIds: participants,
        title,
        message,
      });
      return {
        detail: `chat thread ${result.threadId} created`,
        template: {
          message: rawMessage,
          conversationName: rawConversationName,
        },
        resolved: {
          message,
          conversationName,
          recipientCount: participants.length,
        },
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`runSendMessage failed: ${msg}`);
      return { detail: `skipped: ${msg}` };
    }
  }

  private async filterUserIdsByAssigneeRole(
    orgId: string,
    assigneeType: string,
    candidateIds: string[],
  ): Promise<string[]> {
    if (candidateIds.length === 0) return [];

    const upper = assigneeType.toUpperCase();
    let roleSlugs: string[] = [];
    if (upper === 'DSP') roleSlugs = [Roles.DSP];
    else if (upper === 'ADMIN') roleSlugs = [Roles.ADMIN, Roles.SUPERADMIN];
    else if (upper === 'SUPERADMIN') roleSlugs = [Roles.SUPERADMIN];
    else if (upper === 'CARE_COORDINATOR' || upper === 'CARE COORDINATOR')
      roleSlugs = [Roles.CARE_COORDINATOR];
    else roleSlugs = [Roles.ADMIN, Roles.SUPERADMIN];

    const rows = await this.orgUserRepository
      .createQueryBuilder('ou')
      .innerJoin('ou.user', 'u')
      .innerJoin('u.role', 'r')
      .select('u.id', 'id')
      .where('ou.orgId = :orgId', { orgId })
      .andWhere('u.id IN (:...ids)', { ids: candidateIds })
      .andWhere('u.deletedAt IS NULL')
      .andWhere('r.slug IN (:...slugs)', { slugs: roleSlugs })
      .getRawMany<{ id: string }>();

    const allowed = new Set(rows.map((r) => r.id));
    return candidateIds.filter((id) => allowed.has(id));
  }

  private async runCreateNotification(
    workflowId: string,
    orgId: string,
    targetObject: TargetObject,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
  ): Promise<StepRunResult> {
    const { visitId } = this.resolveActionItemRelatedRefs(
      targetObject,
      context,
    );
    const skipWhenEscalationExists = props.skipWhenEscalationExists === true;
    if (visitId && skipWhenEscalationExists) {
      const dedupKey = buildIncompleteShiftEscalationDedupKey(visitId);
      const existing = await this.actionItemRepository
        .createQueryBuilder('ai')
        .where('ai.org_id = :orgId', { orgId })
        .andWhere('ai.status = :status', { status: ActionItemStatus.PENDING })
        .andWhere("ai.context->>'dedupKey' = :dedupKey", { dedupKey })
        .getOne();
      if (existing) {
        return {
          detail: 'skipped: open escalation already exists',
          resolved: { recipientCount: 0, dedupKey, skipped: true },
        };
      }
    }

    const templateContext = this.buildTemplateContext(targetObject, context);
    const templateId = this.toDisplayString(props.templateId, '');
    const rawTitleTemplate = this.toDisplayString(props.title, '');
    const fallbackTitle = this.renderTemplateValue(
      rawTitleTemplate,
      templateContext,
    );
    const assigneeRaw = this.toDisplayString(props.assignee, 'ADMIN');
    const assigneeType = assigneeRaw.toUpperCase();
    // const directGroupId = this.extractDirectGroupAssigneeId(assigneeRaw);

    const explicitIds = this.normalizeAssigneeUserIds(props);
    let userIds: string[];
    if (assigneeType === ASSIGNED_GROUP_ASSIGNEE) {
      userIds = context.assignedGroupId
        ? await this.getAssignedGroupMemberUserIds(
            orgId,
            context.assignedGroupId,
          )
        : [];
    } else if (explicitIds.length > 0) {
      userIds = await this.filterUserIdsByAssigneeRole(
        orgId,
        assigneeType,
        explicitIds,
      );
    } else {
      userIds = await this.resolveAssigneeUserIds(orgId, assigneeType, context);
    }

    const users = userIds.length
      ? await this.userRepository.find({
          where: { id: In(userIds) },
        })
      : [];

    if (!users.length) {
      this.logger.warn(
        context.assignedGroupId
          ? `runCreateNotification: no recipients resolved for assigned group ${context.assignedGroupId}`
          : `runCreateNotification: no recipients resolved for assignee ${assigneeType}`,
      );
      return {
        detail: 'skipped: no notification recipients resolved',
        template: {
          title: rawTitleTemplate,
        },
        resolved: {
          title: fallbackTitle,
          recipientCount: 0,
        },
      };
    }

    const recipientGroups = await this.groupRecipientsByTagOverride(
      orgId,
      templateId,
      props.tagOverrides,
      users,
    );

    let channelTemplateSummary: Record<
      string,
      { subject: string; body: string }
    > = {};
    let channelResolvedSummary: Record<
      string,
      { subject: string; body: string }
    > = {};
    const tagOverrideSummary: {
      tagId: string;
      templateId: string;
      recipientCount: number;
    }[] = [];

    for (const group of recipientGroups) {
      const template = group.templateId
        ? await this.notificationTemplateRepository.findOne({
            where: {
              id: group.templateId,
              orgId,
              isActive: true,
              deletedAt: IsNull(),
            },
          })
        : null;
      const templateChannels =
        template?.channels?.length && Array.isArray(template.channels)
          ? template.channels
          : template?.channel
            ? [template.channel]
            : [NotificationTemplateChannel.IN_APP];
      const contentByChannel = this.getWorkflowTemplateContentByChannel(
        template,
        props,
      );
      const summary = await this.deliverNotificationChannels(
        workflowId,
        orgId,
        group.templateId,
        templateChannels,
        contentByChannel,
        rawTitleTemplate,
        templateContext,
        group.users,
        context,
      );
      if (group.tagId) {
        tagOverrideSummary.push({
          tagId: group.tagId,
          templateId: group.templateId,
          recipientCount: group.users.length,
        });
      }
      if (!group.tagId || recipientGroups.length === 1) {
        channelTemplateSummary = summary.templateSummary;
        channelResolvedSummary = summary.resolvedSummary;
      }
    }

    return {
      detail: `notification prepared for ${users.length} recipient(s)`,
      template: {
        title: rawTitleTemplate,
        channels: channelTemplateSummary,
      },
      resolved: {
        title: fallbackTitle,
        channels: channelResolvedSummary,
        recipientCount: users.length,
        ...(tagOverrideSummary.length > 0
          ? { tagOverrides: tagOverrideSummary }
          : {}),
      },
    };
  }

  /**
   * Splits recipients by the first matching tag override (in configured
   * order). Recipients without a matching tag use the step's default template.
   */
  private async groupRecipientsByTagOverride(
    orgId: string,
    defaultTemplateId: string,
    rawOverrides: unknown,
    users: User[],
  ): Promise<{ tagId: string | null; templateId: string; users: User[] }[]> {
    const overrides = normalizeTagOverrides(rawOverrides).filter(
      (override) => !!override.templateId,
    );
    if (overrides.length === 0) {
      return [{ tagId: null, templateId: defaultTemplateId, users }];
    }

    const tagIdsByUser = await this.getActiveTagIdsBySubject(
      orgId,
      TagSubjectType.USER,
      users.map((user) => user.id),
      overrides.map((override) => override.tagId),
    );

    const groups = new Map<
      string,
      { tagId: string | null; templateId: string; users: User[] }
    >();
    for (const user of users) {
      const override = resolveTagOverride(
        overrides,
        tagIdsByUser.get(user.id) ?? [],
      );
      const key = override ? `tag:${override.tagId}` : 'default';
      const existing = groups.get(key);
      if (existing) {
        existing.users.push(user);
        continue;
      }
      groups.set(key, {
        tagId: override?.tagId ?? null,
        templateId: override?.templateId ?? defaultTemplateId,
        users: [user],
      });
    }
    return [...groups.values()];
  }

  private async getActiveTagIdsBySubject(
    orgId: string,
    subjectType: TagSubjectType,
    subjectIds: string[],
    tagIds: string[],
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    if (subjectIds.length === 0 || tagIds.length === 0) return result;
    const rows = await this.tagAssignmentRepository.find({
      where: {
        orgId,
        subjectType,
        subjectId: In([...new Set(subjectIds)]),
        tagId: In([...new Set(tagIds)]),
        deletedAt: IsNull(),
      },
    });
    const now = Date.now();
    for (const row of rows) {
      if (row.expiresAt && new Date(row.expiresAt).getTime() <= now) continue;
      result.set(row.subjectId, [
        ...(result.get(row.subjectId) ?? []),
        row.tagId,
      ]);
    }
    return result;
  }

  /** Tag subject for a workflow record; shift-like targets use the DSP. */
  private getSubjectTagRef(
    targetObject: TargetObject,
    context: WorkflowExecutionContext,
  ): { subjectType: TagSubjectType; subjectId: string } | null {
    const pick = (value: unknown, key: string): string | null => {
      const record = this.toPlainContextRecord(value);
      return this.getRecordString(record, [key]);
    };
    switch (targetObject) {
      case TargetObject.USER: {
        const id = pick(context.user, 'id');
        return id ? { subjectType: TagSubjectType.USER, subjectId: id } : null;
      }
      case TargetObject.PATIENT: {
        const id = pick(context.patient, 'id');
        return id
          ? { subjectType: TagSubjectType.PATIENT, subjectId: id }
          : null;
      }
      case TargetObject.CARE_COORDINATOR: {
        const id = pick(context.careCoordinator, 'id');
        return id
          ? { subjectType: TagSubjectType.CARE_COORDINATOR, subjectId: id }
          : null;
      }
      case TargetObject.VISIT:
      case TargetObject.SHIFT:
      case TargetObject.SHIFT_DOCUMENTATION: {
        const id =
          pick(context.visit, 'dspId') ?? pick(context.payload, 'dspId');
        return id ? { subjectType: TagSubjectType.USER, subjectId: id } : null;
      }
      default:
        return null;
    }
  }

  /** Tag override (first match) for the workflow record, used by repeats. */
  private async resolveSubjectTagOverride(
    orgId: string,
    targetObject: TargetObject,
    context: WorkflowExecutionContext,
    rawOverrides: unknown,
  ): Promise<NotificationTagOverride | null> {
    const overrides = normalizeTagOverrides(rawOverrides);
    if (overrides.length === 0) return null;
    const ref = this.getSubjectTagRef(targetObject, context);
    if (!ref) return null;
    const tagIds = await this.getActiveTagIdsBySubject(
      orgId,
      ref.subjectType,
      [ref.subjectId],
      overrides.map((override) => override.tagId),
    );
    return resolveTagOverride(overrides, tagIds.get(ref.subjectId) ?? []);
  }

  /**
   * Re-reads the workflow record and checks the reminder stop condition
   * configured on a step (e.g. "until the shift notes are filled out").
   */
  async isReminderStopConditionMetForStep(
    workflow: Workflow,
    stepProps: Record<string, unknown>,
    triggerContext: WorkflowExecutionContext,
    orgId: string,
  ): Promise<boolean> {
    const config = getReminderStopConfig(stepProps);
    if (!config.stopCondition) return false;
    const context: WorkflowExecutionContext = { ...triggerContext };
    await this.refreshWorkflowSubject(workflow.targetObject, context, orgId);
    return isReminderStopConditionMet(
      config,
      this.getSubject(workflow.targetObject, context),
    );
  }

  private async refreshWorkflowSubject(
    targetObject: TargetObject,
    context: WorkflowExecutionContext,
    orgId: string,
  ): Promise<void> {
    if (
      targetObject === TargetObject.VISIT ||
      targetObject === TargetObject.SHIFT ||
      targetObject === TargetObject.SHIFT_DOCUMENTATION
    ) {
      await this.hydrateWorkflowContext(targetObject, context, orgId);
      return;
    }
    if (targetObject === TargetObject.USER) {
      const id = this.getRecordString(this.toPlainContextRecord(context.user), [
        'id',
      ]);
      const user = id
        ? await this.userRepository.findOne({ where: { id } })
        : null;
      if (user) context.user = user;
      return;
    }
    if (targetObject === TargetObject.PATIENT) {
      const id = this.getRecordString(
        this.toPlainContextRecord(context.patient),
        ['id'],
      );
      const patient = id
        ? await this.patientRepository.findOne({ where: { id, orgId } })
        : null;
      if (patient) context.patient = patient;
      return;
    }
    if (targetObject === TargetObject.CARE_COORDINATOR) {
      const id = this.getRecordString(
        this.toPlainContextRecord(context.careCoordinator),
        ['id'],
      );
      const careCoordinator = id
        ? await this.careCoordinatorRepository.findOne({ where: { id, orgId } })
        : null;
      if (careCoordinator) context.careCoordinator = careCoordinator;
    }
  }

  private async deliverNotificationChannels(
    workflowId: string,
    orgId: string,
    templateId: string,
    templateChannels: NotificationTemplateChannel[],
    contentByChannel: NotificationTemplateContentByChannel,
    rawTitleTemplate: string,
    templateContext: Record<string, unknown>,
    users: User[],
    context: WorkflowExecutionContext,
  ): Promise<{
    templateSummary: Record<string, { subject: string; body: string }>;
    resolvedSummary: Record<string, { subject: string; body: string }>;
  }> {
    const userIds = users.map((user) => user.id);
    const channelTemplateSummary: Record<
      string,
      { subject: string; body: string }
    > = {};
    const channelResolvedSummary: Record<
      string,
      { subject: string; body: string }
    > = {};

    for (const channel of templateChannels) {
      const channelContent = contentByChannel[channel];
      const subjectTemplate = this.toDisplayString(
        channelContent?.subject ?? rawTitleTemplate,
        '',
      );
      const bodyTemplate = this.toDisplayString(channelContent?.body, '');
      const subjectValue = this.renderTemplateValue(
        subjectTemplate,
        templateContext,
      );
      const bodyValue = this.renderTemplateValue(bodyTemplate, templateContext);
      channelTemplateSummary[channel] = {
        subject: subjectTemplate,
        body: bodyTemplate,
      };
      channelResolvedSummary[channel] = {
        subject: subjectValue,
        body: bodyValue,
      };

      if (channel === NotificationTemplateChannel.IN_APP) {
        const payloads = users.map((user) => {
          const recipientName = `${user.firstName} ${user.lastName}`.trim();
          const recipientEmail = user.email;
          const renderedTitle = subjectValue
            .replace(/\{\{\s*name\s*\}\}/g, recipientName)
            .replace(/\{\{\s*email\s*\}\}/g, recipientEmail);
          const renderedMessage = bodyValue
            .replace(/\{\{\s*name\s*\}\}/g, recipientName)
            .replace(/\{\{\s*email\s*\}\}/g, recipientEmail);
          return {
            userId: user.id,
            event: NotificatinEvent.WORKFLOW_NOTIFICATION,
            title: renderedTitle || 'Workflow',
            message: renderedMessage || '(no message)',
          };
        });
        await this.notificationService.saveAndEmitBulkNotifications(payloads);
        await this.saveWorkflowDeliveryLogs(
          workflowId,
          orgId,
          templateId || null,
          userIds,
          channel,
          WorkflowNotificationDeliveryStatus.SENT,
        );
        continue;
      }

      if (channel === NotificationTemplateChannel.EMAIL) {
        await this.sendWorkflowEmails(
          workflowId,
          orgId,
          templateId || null,
          users,
          subjectValue || 'Workflow',
          bodyValue || '(no message)',
        );
        continue;
      }

      if (channel === NotificationTemplateChannel.TEXT) {
        await this.sendWorkflowTexts(
          workflowId,
          orgId,
          templateId || null,
          users,
          bodyValue || '(no message)',
        );
        continue;
      }

      if (channel === NotificationTemplateChannel.PHONE_CALL) {
        if (canPlaceTwilioCalls(this.getTwilioConfig())) {
          await this.sendWorkflowTwilioMessages(
            NotificationTemplateChannel.PHONE_CALL,
            workflowId,
            orgId,
            templateId || null,
            users,
            bodyValue || subjectValue || 'You have a new reminder.',
          );
          continue;
        }

        // Without Twilio voice, fall back to a manual phone follow-up alert.
        const phoneCallUsers = users.filter(
          (user) => user.phone && user.phone.trim().length > 0,
        );

        if (phoneCallUsers.length > 0) {
          let targetName = '';
          let targetPhone = '';
          let targetType = 'User';

          if (context.user) {
            targetName =
              `${(context.user as any).firstName || ''} ${(context.user as any).lastName || ''}`.trim();
            targetPhone = (context.user as any).phone || '';
            targetType = 'DSP/User';
          } else if (context.careCoordinator) {
            targetName =
              `${(context.careCoordinator as any).firstName || ''} ${(context.careCoordinator as any).lastName || ''}`.trim();
            targetPhone = (context.careCoordinator as any).phone || '';
            targetType = 'Care Coordinator';
          } else if (context.patient) {
            targetName =
              `${(context.patient as any).firstName || ''} ${(context.patient as any).lastName || ''}`.trim();
            targetPhone = (context.patient as any).phone || '';
            targetType = 'Client';
          }

          const payloads = phoneCallUsers.map((user) => {
            const recipientName = `${user.firstName} ${user.lastName}`.trim();
            const recipientEmail = user.email;
            const renderedTitle = subjectValue
              .replace(/\{\{\s*name\s*\}\}/g, recipientName)
              .replace(/\{\{\s*email\s*\}\}/g, recipientEmail);

            let renderedMessage = bodyValue
              .replace(/\{\{\s*name\s*\}\}/g, recipientName)
              .replace(/\{\{\s*email\s*\}\}/g, recipientEmail);

            if (
              !renderedMessage ||
              renderedMessage.trim() === '(no message)' ||
              renderedMessage.trim() === ''
            ) {
              if (targetPhone) {
                renderedMessage = `Please contact ${targetType} ${targetName || 'user'} with number ${targetPhone}`;
              } else if (targetName) {
                renderedMessage = `Please contact ${targetType} ${targetName}`;
              } else {
                renderedMessage = `Manual phone-call follow-up task required.`;
              }
            } else {
              if (targetName) {
                renderedMessage = renderedMessage.replace(
                  /\{\{\s*targetName\s*\}\}/g,
                  targetName,
                );
              }
              if (targetPhone) {
                renderedMessage = renderedMessage
                  .replace(/\{\{\s*targetPhone\s*\}\}/g, targetPhone)
                  .replace(/\{\{\s*phone\s*\}\}/g, targetPhone)
                  .replace(/\{\{\s*contactNumber\s*\}\}/g, targetPhone);
              }

              if (targetPhone && !renderedMessage.includes(targetPhone)) {
                renderedMessage = `${renderedMessage}\n\nContact: ${targetName || 'User'} (${targetPhone})`;
              }
            }

            return {
              userId: user.id,
              event: NotificatinEvent.WORKFLOW_NOTIFICATION,
              title: renderedTitle || 'Phone Follow-up Required',
              message:
                renderedMessage || 'Manual phone-call follow-up task required.',
              channel: 'PHONE_CALL',
            };
          });
          await this.notificationService.saveAndEmitBulkNotifications(payloads);
        }

        await this.saveWorkflowDeliveryLogs(
          workflowId,
          orgId,
          templateId || null,
          userIds,
          channel,
          WorkflowNotificationDeliveryStatus.PENDING,
          'Manual phone-call follow-up task pending',
        );
      }
    }

    return {
      templateSummary: channelTemplateSummary,
      resolvedSummary: channelResolvedSummary,
    };
  }

  private async runCreateActionItem(
    orgId: string,
    targetObject: TargetObject,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
    opts: ExecuteWorkflowOptions,
    workflowId?: string,
    creatorId?: string | null,
  ): Promise<StepRunResult> {
    const templateContext = this.buildTemplateContext(targetObject, context);
    const rawTitle = typeof props.title === 'string' ? props.title.trim() : '';
    const rawDetails =
      typeof props.details === 'string' ? props.details.trim() : '';
    const priority =
      (props.priority as ActionItemPriority) || ActionItemPriority.MEDIUM;
    const taskAction = this.toDisplayString(props.taskAction, '').toUpperCase();
    const escalationType = this.toDisplayString(
      props.escalationType,
      INCOMPLETE_SHIFT_ESCALATION_TYPE,
    );

    const title = this.renderTemplateValue(rawTitle, templateContext);
    const details = this.renderTemplateValue(rawDetails, templateContext);

    const assigneeRaw = this.toDisplayString(props.assignee, 'ADMIN');
    const assigneeType = assigneeRaw.toUpperCase();
    const directGroupId = this.extractDirectGroupAssigneeId(assigneeRaw, props);

    const explicitIds = this.normalizeAssigneeUserIds(props);
    let targetUserIds: string[];

    if (assigneeType === DIRECT_GROUP_ASSIGNEE && !directGroupId) {
      targetUserIds = [];
    } else if (assigneeType === ASSIGNED_GROUP_ASSIGNEE || directGroupId) {
      const effectiveGroupId =
        assigneeType === ASSIGNED_GROUP_ASSIGNEE
          ? context.assignedGroupId
          : directGroupId;
      targetUserIds = effectiveGroupId
        ? await this.getAssignedGroupMemberUserIds(orgId, effectiveGroupId)
        : [];
    } else if (explicitIds.length > 0) {
      targetUserIds = await this.filterUserIdsByAssigneeRole(
        orgId,
        assigneeType,
        explicitIds,
      );
    } else {
      targetUserIds = await this.resolveAssigneeUserIds(
        orgId,
        assigneeType,
        context,
      );
    }

    const assignedGroupId =
      assigneeType === ASSIGNED_GROUP_ASSIGNEE
        ? (context.assignedGroupId ?? null)
        : directGroupId;

    const { visitId, clientId, dspId } = this.resolveActionItemRelatedRefs(
      targetObject,
      context,
    );

    const taskType = (props.taskType as any) || null;
    const requiresVerification = Boolean(props.requiresVerification);
    const verifierId = requiresVerification
      ? (props.verifierId as string) || creatorId || null
      : null;
    const sendAutoNotifications = props.sendAutoNotifications !== false;

    // Only set OPEN if it is actually a task and verification is required,
    // otherwise fallback to PENDING or whatever the default is (PENDING).
    // The requirement says "OPEN" -> "COMPLETED" for simple tasks too.
    // Wait, the schema defaults to PENDING. For new workflow tasks, we can explicitly set OPEN.
    const initialStatus = 'OPEN'; // from ActionItemStatus enum, string is fine
    const shouldUseEscalationDedup =
      taskAction === WORKFLOW_TASK_ACTION.APPROVE_REJECT_SHIFT ||
      escalationType === INCOMPLETE_SHIFT_ESCALATION_TYPE;
    const dedupKey =
      shouldUseEscalationDedup && visitId
        ? buildIncompleteShiftEscalationDedupKey(visitId)
        : typeof props.dedupKey === 'string' && props.dedupKey.trim()
          ? props.dedupKey.trim()
          : null;

    if (dedupKey) {
      const existing = await this.actionItemRepository
        .createQueryBuilder('ai')
        .where('ai.org_id = :orgId', { orgId })
        .andWhere('ai.status = :status', { status: ActionItemStatus.PENDING })
        .andWhere("ai.context->>'dedupKey' = :dedupKey", { dedupKey })
        .getOne();
      if (existing) {
        return {
          detail: 'skipped: open escalation already exists',
          resolved: {
            title: title || 'Workflow Task',
            details: details || '',
            recipientCount: 0,
            dedupKey,
            skipped: true,
          },
        };
      }
    }

    const actionContext: Record<string, unknown> = {
      ...(dedupKey ? { dedupKey, escalationType } : {}),
      ...(taskAction ? { actionType: taskAction } : {}),
      ...(visitId ? { visitId } : {}),
      ...(dspId ? { dspId } : {}),
      ...(clientId ? { clientId } : {}),
      workflowId,
      executionId: opts.executionId ?? opts.appendToLogId ?? null,
      openShiftApproval:
        taskAction === WORKFLOW_TASK_ACTION.APPROVE_REJECT_SHIFT,
    };

    const workflowTaskKey = dedupKey ? `WORKFLOW:${dedupKey}` : null;

    if (targetUserIds.length > 0) {
      const effectiveTargetUserIds =
        taskAction === WORKFLOW_TASK_ACTION.APPROVE_REJECT_SHIFT && dspId
          ? targetUserIds.filter((uid) => uid !== dspId)
          : targetUserIds;

      const entities = effectiveTargetUserIds.map((uid) =>
        this.actionItemRepository.create({
          orgId,
          type: ActionItemType.TASK,
          alertType: AlertType.WORKFLOW_GENERATED,
          taskSource: TaskSource.WORKFLOW,
          taskKey: workflowTaskKey,
          title: title || 'Workflow Task',
          details: details || '',
          priority,
          status: initialStatus as any,
          assignedToId: uid,
          assignedGroupId,
          visitId,
          clientId,
          dspId:
            taskAction === WORKFLOW_TASK_ACTION.APPROVE_REJECT_SHIFT
              ? dspId
              : (dspId ?? (assigneeType === 'DSP' ? uid : null)),
          taskType,
          requiresVerification,
          verifierId,
          workflowId,
          shiftId: visitId,
          sendAutoNotifications,
          context: actionContext,
        }),
      );
      const savedEntities = await this.actionItemRepository.save(entities);

      if (sendAutoNotifications) {
        const payloads = savedEntities
          .filter((e) => e.assignedToId != null)
          .map((entity) => ({
            userId: entity.assignedToId!,
            event: NotificatinEvent.TASK_LIFECYCLE,
            title: 'New Task Assigned',
            message: withActionCenterDeepLink(
              `You have been assigned a new task: ${entity.title}`,
              entity.id,
            ),
            channel: actionCenterNotificationChannel(entity.id),
            status: NotificationStatus.UNREAD,
          }));
        if (payloads.length > 0) {
          await this.notificationService.saveAndEmitBulkNotifications(payloads);
        }
      }
    } else if (assignedGroupId || assigneeType === 'ADMIN') {
      const savedGroupTask = await this.actionItemRepository.save(
        this.actionItemRepository.create({
          orgId,
          type: ActionItemType.TASK,
          alertType: AlertType.WORKFLOW_GENERATED,
          taskSource: TaskSource.WORKFLOW,
          taskKey: workflowTaskKey,
          title: title || 'Workflow Task',
          details: details || '',
          priority,
          status: initialStatus as any,
          assignedToId: null,
          assignedGroupId,
          visitId,
          clientId,
          dspId,
          taskType,
          requiresVerification,
          verifierId,
          workflowId,
          shiftId: visitId,
          sendAutoNotifications,
          context: actionContext,
        }),
      );
      if (sendAutoNotifications && assignedGroupId) {
        // Find all users in the group and notify them
        const groupUserIds = await this.getAssignedGroupMemberUserIds(
          orgId,
          assignedGroupId,
        );
        if (groupUserIds.length > 0) {
          const payloads = groupUserIds.map((uid) => ({
            userId: uid,
            event: NotificatinEvent.TASK_LIFECYCLE,
            title: 'New Group Task Assigned',
            message: withActionCenterDeepLink(
              `Your group has been assigned a new task: ${title || 'Workflow Task'}`,
              savedGroupTask.id,
            ),
            channel: actionCenterNotificationChannel(savedGroupTask.id),
            status: NotificationStatus.UNREAD,
          }));
          await this.notificationService.saveAndEmitBulkNotifications(payloads);
        }
      }
    }

    return {
      detail: `task created for ${targetUserIds.length || (assignedGroupId ? 1 : 0)} target(s)`,
      template: {
        title: rawTitle,
        details: rawDetails,
        taskAction,
      },
      resolved: {
        title: title || 'Workflow Task',
        details: details || '',
        recipientCount: targetUserIds.length,
        dedupKey,
        actionType: taskAction || null,
      },
    };
  }

  private getWorkflowTemplateContentByChannel(
    template: NotificationTemplate | null,
    props: Record<string, unknown>,
  ): NotificationTemplateContentByChannel {
    if (
      template?.contentByChannel &&
      Object.keys(template.contentByChannel).length
    ) {
      return template.contentByChannel;
    }

    const fallbackChannel =
      template?.channel ?? NotificationTemplateChannel.IN_APP;
    const fallbackSubject = this.toDisplayString(
      template?.subject ?? props.title,
      '',
    );
    const fallbackBody = this.toDisplayString(
      template?.body ?? props.message ?? props.alertMessage ?? props.body,
      '',
    );

    return {
      [fallbackChannel]:
        fallbackChannel === NotificationTemplateChannel.EMAIL
          ? { subject: fallbackSubject, body: fallbackBody }
          : { body: fallbackBody },
    };
  }

  private async sendWorkflowEmails(
    workflowId: string,
    orgId: string,
    templateId: string | null,
    users: User[],
    subject: string,
    body: string,
  ): Promise<void> {
    for (const user of users) {
      try {
        const recipientName = `${user.firstName} ${user.lastName}`.trim();
        const recipientEmail = user.email;
        const renderedSubject = subject
          .replace(/\{\{\s*name\s*\}\}/g, recipientName)
          .replace(/\{\{\s*email\s*\}\}/g, recipientEmail);
        const renderedBody = body
          .replace(/\{\{\s*name\s*\}\}/g, recipientName)
          .replace(/\{\{\s*email\s*\}\}/g, recipientEmail);

        await this.mailService.sendRawMail({
          to: user.email,
          subject: renderedSubject,
          html: renderedBody,
          text: renderedBody,
        });
        await this.workflowDeliveryLogRepository.save({
          workflowId,
          orgId,
          templateId,
          userId: user.id,
          channel: NotificationTemplateChannel.EMAIL,
          status: WorkflowNotificationDeliveryStatus.SENT,
          recipient: user.email,
          errorMessage: null,
        });
      } catch (error) {
        await this.workflowDeliveryLogRepository.save({
          workflowId,
          orgId,
          templateId,
          userId: user.id,
          channel: NotificationTemplateChannel.EMAIL,
          status: WorkflowNotificationDeliveryStatus.FAILED,
          recipient: user.email,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private async saveWorkflowDeliveryLogs(
    workflowId: string,
    orgId: string,
    templateId: string | null,
    userIds: string[],
    channel: string,
    status: WorkflowNotificationDeliveryStatus,
    message?: string,
  ): Promise<void> {
    await this.workflowDeliveryLogRepository.save(
      userIds.map((userId) =>
        this.workflowDeliveryLogRepository.create({
          workflowId,
          orgId,
          templateId,
          userId,
          channel,
          status,
          recipient: null,
          errorMessage: message ?? null,
        }),
      ),
    );
  }

  private async sendWorkflowTexts(
    workflowId: string,
    orgId: string,
    templateId: string | null,
    users: User[],
    body: string,
  ): Promise<void> {
    await this.sendWorkflowTwilioMessages(
      NotificationTemplateChannel.TEXT,
      workflowId,
      orgId,
      templateId,
      users,
      body,
    );
  }

  private getTwilioConfig() {
    return getTwilioConfig((key) => this.configService.get<string>(key));
  }

  /**
   * Delivers TEXT (SMS) or PHONE_CALL (text-to-speech voice call) via Twilio.
   * When Twilio is not configured every recipient gets a
   * SKIPPED_NOT_CONFIGURED delivery log instead of an error.
   */
  private async sendWorkflowTwilioMessages(
    channel:
      | NotificationTemplateChannel.TEXT
      | NotificationTemplateChannel.PHONE_CALL,
    workflowId: string,
    orgId: string,
    templateId: string | null,
    users: User[],
    body: string,
  ): Promise<void> {
    const twilio = this.getTwilioConfig();
    const configured =
      channel === NotificationTemplateChannel.PHONE_CALL
        ? canPlaceTwilioCalls(twilio)
        : !!twilio;

    for (const user of users) {
      const phone = user.phone?.trim() || null;
      if (!configured || !twilio) {
        await this.workflowDeliveryLogRepository.save({
          workflowId,
          orgId,
          templateId,
          userId: user.id,
          channel,
          status: WorkflowNotificationDeliveryStatus.SKIPPED_NOT_CONFIGURED,
          recipient: phone,
          errorMessage: 'Twilio is not configured',
        });
        continue;
      }
      try {
        if (!phone) {
          throw new Error('Recipient phone missing');
        }
        const recipientName = `${user.firstName} ${user.lastName}`.trim();
        const recipientEmail = user.email;
        const renderedBody = body
          .replace(/\{\{\s*name\s*\}\}/g, recipientName)
          .replace(/\{\{\s*email\s*\}\}/g, recipientEmail);

        if (channel === NotificationTemplateChannel.PHONE_CALL) {
          await placeTwilioCall(twilio, phone, renderedBody);
        } else {
          await sendTwilioSms(twilio, phone, renderedBody);
        }
        await this.workflowDeliveryLogRepository.save({
          workflowId,
          orgId,
          templateId,
          userId: user.id,
          channel,
          status: WorkflowNotificationDeliveryStatus.SENT,
          recipient: phone,
          errorMessage: null,
        });
      } catch (error) {
        await this.workflowDeliveryLogRepository.save({
          workflowId,
          orgId,
          templateId,
          userId: user.id,
          channel,
          status: WorkflowNotificationDeliveryStatus.FAILED,
          recipient: phone,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private renderTemplateValue(
    value: string,
    context: Record<string, unknown>,
  ): string {
    return resolveWorkflowTemplate(value, context);
  }

  private async getAssignedGroupMemberUserIds(
    orgId: string,
    groupId: string,
  ): Promise<string[]> {
    const rows = await this.groupMemberRepository
      .createQueryBuilder('member')
      .innerJoin('member.user', 'u')
      .innerJoin(
        OrgUser,
        'ou',
        'ou.userId = member.userId AND ou.orgId = :orgId',
        { orgId },
      )
      .select('member.userId', 'userId')
      .where('member.groupId = :groupId', { groupId })
      .andWhere('u.deletedAt IS NULL')
      .getRawMany<{ userId: string }>();

    return [...new Set(rows.map((row) => row.userId).filter(Boolean))];
  }

  private async resolveAssigneeUserIds(
    orgId: string,
    assigneeType: string,
    context: WorkflowExecutionContext,
  ): Promise<string[]> {
    if (
      assigneeType === 'DSP' &&
      context.visit &&
      typeof (context.visit as Visit).dspId === 'string'
    ) {
      return [(context.visit as Visit).dspId];
    }

    if (
      assigneeType === 'DSP' &&
      context.user &&
      typeof (context.user as User).id === 'string'
    ) {
      return [(context.user as User).id];
    }

    const roleSlugs: string[] = [];
    if (assigneeType === 'DSP') roleSlugs.push(Roles.DSP);
    else if (
      assigneeType === 'CARE_COORDINATOR' ||
      assigneeType === 'CARE COORDINATOR'
    )
      roleSlugs.push(Roles.CARE_COORDINATOR);
    else if (assigneeType === 'ADMIN')
      roleSlugs.push(Roles.ADMIN, Roles.SUPERADMIN);
    else if (assigneeType === 'SUPERADMIN') roleSlugs.push(Roles.SUPERADMIN);
    else roleSlugs.push(Roles.ADMIN, Roles.SUPERADMIN);

    const rows = await this.orgUserRepository
      .createQueryBuilder('ou')
      .innerJoin('ou.user', 'u')
      .innerJoin('u.role', 'r')
      .select('u.id', 'id')
      .where('ou.orgId = :orgId', { orgId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere('r.slug IN (:...slugs)', { slugs: roleSlugs })
      .getRawMany<{ id: string }>();

    return [...new Set(rows.map((r) => r.id))];
  }

  private async groupExistsInOrg(
    orgId: string,
    groupId: string,
  ): Promise<boolean> {
    const count = await this.groupRepository.count({
      where: { id: groupId, orgId, deletedAt: IsNull() },
    });
    return count > 0;
  }

  private async userExistsInOrg(
    orgId: string,
    userId: string,
  ): Promise<boolean> {
    const count = await this.orgUserRepository
      .createQueryBuilder('ou')
      .innerJoin('ou.user', 'u')
      .where('ou.orgId = :orgId', { orgId })
      .andWhere('u.id = :userId', { userId })
      .andWhere('u.deletedAt IS NULL')
      .getCount();
    return count > 0;
  }

  private async runAssignGroup(
    orgId: string,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
  ): Promise<StepRunResult> {
    const groupId = props.groupId as string;
    const action = this.toDisplayString(props.action, 'add').toLowerCase();
    const userId =
      context.user && typeof (context.user as User).id === 'string'
        ? (context.user as User).id
        : undefined;
    if (!groupId) return { detail: 'skipped: group missing' };

    if (!(await this.groupExistsInOrg(orgId, groupId))) {
      this.logger.warn(`runAssignGroup: group ${groupId} is not available`);
      return { detail: 'skipped: selected group is not available' };
    }
    context.assignedGroupId = groupId;

    if (!userId) {
      return { detail: 'assigned group selected for downstream alert' };
    }

    const userExists = await this.userExistsInOrg(orgId, userId);
    if (!userExists) {
      this.logger.warn(`runAssignGroup: user ${userId} is not available`);
      return { detail: 'skipped: selected user is not available' };
    }

    if (action === 'remove') {
      await this.groupMemberRepository.delete({ groupId, userId });
      return {};
    } else {
      const exists = await this.groupMemberRepository.findOne({
        where: { groupId, userId },
      });
      if (!exists) {
        await this.groupMemberRepository.save(
          this.groupMemberRepository.create({
            groupId,
            userId,
            createdBy: null,
          }),
        );
      }
    }
    return { detail: 'assigned group selected for downstream alert' };
  }

  private async runAssignForms(
    orgId: string,
    targetObject: TargetObject,
    triggerType: TriggerType,
    props: Record<string, unknown>,
    context: WorkflowExecutionContext,
  ): Promise<StepRunResult> {
    if (
      triggerType !== TriggerType.CREATION ||
      targetObject !== TargetObject.PATIENT
    ) {
      return {
        detail: 'skipped: available only for Client Creation workflows',
      };
    }

    const triggerClientId = this.getRecordString(
      this.toPlainContextRecord(context.patient),
      ['id'],
    );
    if (!triggerClientId) {
      return { detail: 'skipped: target client not available in context' };
    }

    const templateId =
      typeof props.templateId === 'string'
        ? props.templateId.trim()
        : Array.isArray(props.templateIds)
          ? String(props.templateIds[0] ?? '').trim()
          : '';
    if (!templateId) {
      return { detail: 'skipped: no form selected' };
    }

    const template = await this.formTemplateRepository.findOne({
      where: {
        id: templateId,
        orgId,
        status: FormTemplateStatus.PUBLISHED,
        deletedAt: IsNull(),
      },
      select: ['id', 'name', 'templateType', 'targetEntityIds'],
    });
    if (!template) {
      return { detail: 'skipped: selected form not found' };
    }

    const assignToAssociatedDsps = getAssignToAssociatedDsps(props);

    if (template.templateType !== FormTemplateType.GENERIC_FORM) {
      return { detail: 'skipped: selected form type is not allowed' };
    }

    const recipientIds = assignToAssociatedDsps
      ? await resolveClientAssociatedDspIds(
          this.caregiverPatientRepository,
          this.orgUserRepository,
          orgId,
          triggerClientId,
        )
      : await resolveAssignFormsRecipientUserIds(
          this.orgUserRepository,
          this.caregiverPatientRepository,
          orgId,
          triggerClientId,
          props,
        );
    if (recipientIds.length === 0) {
      return { detail: 'skipped: no assignees resolved' };
    }

    const existingIds = Array.isArray(template.targetEntityIds)
      ? template.targetEntityIds
      : [];
    const existingSet = new Set(existingIds);
    const newIds = recipientIds.filter((id) => !existingSet.has(id));
    if (newIds.length > 0) {
      template.targetEntityIds = [...existingIds, ...newIds];
      await this.formTemplateRepository.save(template);

      const triggerClient = await this.patientRepository.findOne({
        where: { id: triggerClientId, orgId },
        select: ['firstName', 'lastName'],
      });
      const triggerClientName = formatPersonDisplayName(
        triggerClient?.firstName,
        triggerClient?.lastName,
      );
      const assignedMessage = buildFormAssignedNotificationMessage(
        template.name,
        { clientName: triggerClientName },
      );

      await this.notificationService.saveAndEmitBulkNotifications(
        newIds.map((userId) => ({
          userId,
          event: NotificatinEvent.FORM_ASSIGNED,
          title: 'New Form Assigned',
          message: withFormDeepLink(assignedMessage, template.id),
          channel: formNotificationChannel(template.id),
          status: NotificationStatus.UNREAD,
        })),
      );
    }

    const assignedCount = newIds.length;
    const alreadyAssignedCount = recipientIds.length - assignedCount;

    return {
      detail:
        assignedCount > 0
          ? `form assigned: ${assignedCount}`
          : alreadyAssignedCount > 0
            ? 'form already assigned'
            : 'form assigned: 0',
      template: { templateId },
      resolved: {
        assignedTemplateId: template.id,
        assignedTemplateName: template.name,
        assignedUserIds: recipientIds,
        newlyAssignedCount: assignedCount,
        triggerClientId,
        assignToAssociatedDsps,
      },
    };
  }

  private readonly contextKeyMap: Record<string, string> = {
    VISIT: 'visit',
    USER: 'user',
    PATIENT: 'patient',
    CARE_COORDINATOR: 'careCoordinator',
    GROUP: 'group',
    FORM_TEMPLATE: 'payload',
    FORM_SUBMISSION: 'payload',
    CARE_PLAN: 'payload',
    SHIFT: 'visit',
    SHIFT_DOCUMENTATION: 'visit',
    AI_SUGGESTION: 'payload',
  };

  /**
   * Quick existence check — returns true only when at least one ACTIVE workflow
   * is configured for this org + targetObject + triggerType combination.
   * Prevents any engine work on normal operations that have no workflow attached.
   */
  private async hasActiveWorkflow(
    orgId: string,
    targetObject: TargetObject,
    triggerType: TriggerType,
  ): Promise<boolean> {
    const count = await this.workflowRepository.count({
      where: {
        orgId,
        status: WorkflowStatus.ACTIVE,
        targetObject,
        triggerType,
        deletedAt: IsNull(),
      },
    });
    return count > 0;
  }

  @OnEvent('entity.lifecycle')
  async handleEntityLifecycle(event: EntityLifecycleEvent): Promise<void> {
    // Only proceed if at least one active workflow is configured for this
    // org + entity + trigger combination — avoids DB overhead on normal operations.
    const hasWorkflow = await this.hasActiveWorkflow(
      event.orgId,
      event.targetObject as TargetObject,
      event.triggerType as TriggerType,
    ).catch(() => false);

    if (!hasWorkflow) return;

    const key = this.contextKeyMap[event.targetObject] ?? 'payload';
    await this.evaluateEventTriggers(
      event.orgId,
      event.targetObject as TargetObject,
      event.triggerType as TriggerType,
      { [key]: event.record, ...(event.context ?? {}) },
    ).catch((err) =>
      this.logger.error(
        `[WorkflowEngine] entity.lifecycle trigger failed for ${event.targetObject}/${event.triggerType}: ${err}`,
      ),
    );
  }
}
