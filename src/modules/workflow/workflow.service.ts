import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, IsNull, Repository } from 'typeorm';
import { Workflow } from './entities/workflow.entity';
import { WorkflowStep } from './entities/workflow-step.entity';
import { WorkflowConnection } from './entities/workflow-connection.entity';
import { WorkflowLog } from './entities/workflow-log.entity';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { UpdateWorkflowStatusDto } from './dto/update-workflow-status.dto';
import { AuthTokenPayload, CommonPaginationOptionType } from '@common/types';
import { ActivityLogsService } from '@modules/activity-logs/activity-logs.service';
import { ACTIVITY_LOGS, Roles, UserStatus } from '@common/constants';
import { successResponse } from '@common/utils';
import {
  StepType,
  TargetObject,
  TriggerType,
  WorkflowStatus,
  WorkflowLogStatus,
} from '@modules/workflow/types';
import { DSPTaskType } from '@modules/action-item/entities/action-item.entity';
import { resolveSendMessageRecipientUserIds as resolveSendMessageRecipients } from './send-message-recipients.util';
import {
  countValidAssignFormsRecipientUserIds,
  getAssignToAssociatedDsps,
  normalizeAssignFormsAssigneeRoles,
  normalizeAssignFormsAssigneeSelections,
  WORKFLOW_ASSIGN_FORMS_ALL,
} from './assign-forms-recipients.util';
import {
  WorkflowEngineService,
  type WorkflowExecutionContext,
} from './workflow-engine.service';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { NotificationTemplate } from '@modules/notification/notification-template/entities/notification-template.entity';
import { NotificationTemplateAvailability } from '@modules/notification/notification-template/entities/notification-template-availability.entity';
import {
  FormTemplate,
  FormTemplateStatus,
  FormTemplateType,
} from '@modules/form-template/entities/form-template.entity';
import {
  getWorkflowVariablesForTarget,
  normalizeVariableTargetObject,
} from './constants/workflow-variables.constants';
import {
  getReminderStopConfig,
  normalizeTagOverrides,
  ReminderStopCondition,
  validateReminderStopConfig,
  validateTagOverrides,
} from './utils/notification-reminder.util';

const ACTION_STEP_TYPES: StepType[] = [
  StepType.UPDATE_RECORD,
  StepType.CREATE_NOTIFICATION,
  StepType.CREATE_TASK,
  StepType.CREATE_ACTION_ITEM,
  StepType.ASSIGN_FORMS,
  StepType.SEND_MESSAGE,
  StepType.ASSIGN_GROUP,
];
const ASSIGNED_GROUP_ASSIGNEE = 'ASSIGNED_GROUP';
const DIRECT_GROUP_ASSIGNEE = 'GROUP';
const GROUP_ASSIGNEE_PREFIX = 'GROUP:';
const CREATE_TASK_ASSIGNEES = new Set([
  'DSP',
  'ADMIN',
  'SUPERADMIN',
  'CARE_COORDINATOR',
  DIRECT_GROUP_ASSIGNEE,
  ASSIGNED_GROUP_ASSIGNEE,
]);
const ACTION_ITEM_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
const SCHEDULE_ACTIVATION_LEAD_MS = 5 * 60_000;

function isCreateTaskStepType(stepType: StepType): boolean {
  return (
    stepType === StepType.CREATE_TASK ||
    stepType === StepType.CREATE_ACTION_ITEM
  );
}

function extractDirectGroupAssigneeId(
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
const SUPPORTED_TRIGGERS_BY_TARGET: Record<TargetObject, Set<TriggerType>> = {
  [TargetObject.VISIT]: new Set([
    TriggerType.CREATION,
    TriggerType.UPDATE,
    TriggerType.STATUS_CHANGE,
    TriggerType.FIELD_UPDATE,
  ]),
  [TargetObject.USER]: new Set([
    TriggerType.CREATION,
    TriggerType.UPDATE,
    TriggerType.STATUS_CHANGE,
    TriggerType.DELETION,
  ]),
  [TargetObject.PATIENT]: new Set([
    TriggerType.CREATION,
    TriggerType.UPDATE,
    TriggerType.FIELD_UPDATE,
    TriggerType.DELETION,
  ]),
  [TargetObject.CARE_COORDINATOR]: new Set([
    TriggerType.CREATION,
    TriggerType.UPDATE,
    TriggerType.FIELD_UPDATE,
    TriggerType.DELETION,
  ]),
  [TargetObject.GROUP]: new Set([
    TriggerType.CREATION,
    TriggerType.UPDATE,
    TriggerType.STATUS_CHANGE,
    TriggerType.DELETION,
    TriggerType.FIELD_UPDATE,
  ]),
  [TargetObject.TASK]: new Set([
    TriggerType.TASK_COMPLETED,
    TriggerType.TASK_APPROVED,
    TriggerType.TASK_REJECTED,
  ]),
  [TargetObject.ALERT]: new Set(),
  [TargetObject.FORM_TEMPLATE]: new Set([
    TriggerType.DRAFT,
    TriggerType.PUBLISHED,
  ]),
  [TargetObject.FORM_SUBMISSION]: new Set([TriggerType.SUBMITTED]),
  [TargetObject.CARE_PLAN]: new Set([
    TriggerType.CREATION,
    TriggerType.UPDATE,
    TriggerType.ACTIVATED,
  ]),
  [TargetObject.SHIFT]: new Set([TriggerType.STARTED, TriggerType.ENDED]),
  [TargetObject.SHIFT_DOCUMENTATION]: new Set([
    TriggerType.INCOMPLETE,
    TriggerType.COMPLETED,
  ]),
  [TargetObject.AI_SUGGESTION]: new Set([
    TriggerType.GENERATED,
    TriggerType.UNRESOLVED,
  ]),
};

const CONDITION_FIELDS_BY_TARGET: Record<TargetObject, Set<string>> = {
  [TargetObject.VISIT]: new Set([
    'status',
    'serviceType',
    'scheduledStartAt',
    'scheduledEndAt',
    'dateOfService',
    'startedAt',
    'endedAt',
    'submittedAt',
    'dspId',
    'clientId',
    'runningAlertCount',
    'attestation',
    'clientPresent',
    'followUp',
    'medicationReviewed',
    'safetyCheck',
    'notes',
  ]),
  [TargetObject.USER]: new Set([
    'firstName',
    'lastName',
    'email',
    'status',
    'assignedClientId',
    'tagId',
  ]),
  [TargetObject.PATIENT]: new Set([
    'firstName',
    'lastName',
    'status',
    'phone',
    'address',
    'notes',
    'evvException',
    'carePlanLabels',
    'assignedDspId',
    'assignedCareCoordinatorId',
    'tagId',
  ]),
  [TargetObject.CARE_COORDINATOR]: new Set([
    'firstName',
    'lastName',
    'email',
    'phone',
    'type',
    'assignedClientId',
    'tagId',
  ]),
  [TargetObject.GROUP]: new Set(['name', 'status']),
  [TargetObject.TASK]: new Set(['status', 'taskType']),
  [TargetObject.ALERT]: new Set(),
  [TargetObject.FORM_TEMPLATE]: new Set([
    'templateType',
    'targetAudience',
    'userRoleSlugs',
    'userRoles',
  ]),
  [TargetObject.FORM_SUBMISSION]: new Set(['templateType', 'status']),
  [TargetObject.CARE_PLAN]: new Set(['status']),
  [TargetObject.SHIFT]: new Set(['status', 'dspId', 'clientId']),
  [TargetObject.SHIFT_DOCUMENTATION]: new Set([
    'documentationStatus',
    'clientId',
    'daysIncomplete',
  ]),
  [TargetObject.AI_SUGGESTION]: new Set(['suggestionType', 'status']),
};

const ENUM_VALUES_BY_TARGET_FIELD: Partial<
  Record<TargetObject, Record<string, string[]>>
> = {
  [TargetObject.USER]: {
    status: ['ACTIVE', 'INACTIVE'],
  },
  [TargetObject.FORM_TEMPLATE]: {
    userRoleSlugs: [
      Roles.ADMIN,
      Roles.SUPERADMIN,
      Roles.DSP,
      Roles.CARE_COORDINATOR,
    ],
  },
};

const CONDITION_OPERATORS = new Set([
  'equals',
  'not_equals',
  'contains',
  'greater_than',
  'less_than',
  'is_empty',
  'is_not_empty',
  'before',
  'after',
]);
const ASSIGNMENT_CONDITION_OPERATORS = new Set([
  'equals',
  'not_equals',
  'is_empty',
  'is_not_empty',
]);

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
const NOTIFICATION_AVAILABILITY_FIELDS_BY_TARGET: Record<
  TargetObject,
  Set<string>
> = {
  [TargetObject.VISIT]: new Set([
    'notes',
    'attestation',
    'clientPresent',
    'followUp',
    'medicationReviewed',
    'safetyCheck',
  ]),
  [TargetObject.USER]: new Set(['assignedClientId', 'tagId']),
  [TargetObject.PATIENT]: new Set([
    'notes',
    'carePlanLabels',
    'evvException',
    'phone',
    'address',
    'assignedDspId',
    'assignedCareCoordinatorId',
    'tagId',
  ]),
  [TargetObject.CARE_COORDINATOR]: new Set([
    'phone',
    'assignedClientId',
    'tagId',
  ]),
  [TargetObject.GROUP]: new Set(['status']),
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
export class WorkflowService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(Workflow)
    private readonly workflowRepository: Repository<Workflow>,
    @InjectRepository(WorkflowLog)
    private readonly workflowLogRepository: Repository<WorkflowLog>,
    @InjectRepository(FormTemplate)
    private readonly formTemplateRepository: Repository<FormTemplate>,
    private readonly activityLogger: ActivityLogsService,
    private readonly workflowEngine: WorkflowEngineService,
  ) {}

  getVariablesByTarget(targetObjectRaw: string) {
    const targetObject = normalizeVariableTargetObject(targetObjectRaw);
    if (!targetObject) {
      throw new BadRequestException('Invalid targetObject');
    }
    return successResponse(
      { variables: getWorkflowVariablesForTarget(targetObject) },
      'Workflow variables fetched successfully',
    );
  }

  private hasTriggerAndReachableAction(
    steps: { id: string; type: StepType }[],
    connections: { fromStepId: string; toStepId: string }[],
  ): boolean {
    const trigger = steps.find((s) => s.type === StepType.TRIGGER);
    if (!trigger) return false;

    const adj = new Map<string, string[]>();
    for (const c of connections) {
      if (!adj.has(c.fromStepId)) adj.set(c.fromStepId, []);
      adj.get(c.fromStepId)!.push(c.toStepId);
    }

    const visited = new Set<string>();
    const queue = [trigger.id];
    while (queue.length) {
      const id = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      for (const next of adj.get(id) ?? []) {
        if (!visited.has(next)) queue.push(next);
      }
    }

    const stepMap = new Map(steps.map((s) => [s.id, s]));
    return [...visited].some((id) => {
      const s = stepMap.get(id);
      return s && ACTION_STEP_TYPES.includes(s.type);
    });
  }

  private findDanglingScheduleStep(
    steps: { id: string; type: StepType; label?: string }[],
    connections: { fromStepId: string; toStepId: string }[],
  ): { id: string; type: StepType; label?: string } | null {
    return (
      steps.find(
        (step) =>
          step.type === StepType.SCHEDULE &&
          !connections.some((connection) => connection.fromStepId === step.id),
      ) ?? null
    );
  }

  private validateScheduleSteps(
    steps: {
      label: string;
      type: StepType;
      properties?: Record<string, unknown> | null;
    }[],
  ): void {
    for (const step of steps) {
      if (step.type !== StepType.SCHEDULE) continue;

      const label = step.label || 'Schedule';
      const props = step.properties ?? {};
      const timing = typeof props.timing === 'string' ? props.timing : 'delay';

      if (timing !== 'delay' && timing !== 'specific_time') {
        throw new BadRequestException(
          `Schedule step "${label}" supports only delay or specific time`,
        );
      }

      if (timing === 'delay') {
        const delayMs = this.parseScheduleDelayDuration(
          typeof props.delayDuration === 'string' ? props.delayDuration : '',
          label,
        );
        if (delayMs < SCHEDULE_ACTIVATION_LEAD_MS) {
          throw new BadRequestException(
            `Schedule step "${label}" delay must be at least 5 minutes`,
          );
        }
      } else {
        const executeAt =
          typeof props.executeAt === 'string' ? props.executeAt.trim() : '';
        const runAt = new Date(executeAt);
        if (!executeAt || Number.isNaN(runAt.getTime())) {
          throw new BadRequestException(
            `Schedule step "${label}" requires a valid execution time`,
          );
        }
        if (runAt.getTime() < Date.now() + SCHEDULE_ACTIVATION_LEAD_MS) {
          throw new BadRequestException(
            `Schedule step "${label}" execution time must be at least 5 minutes after activation`,
          );
        }
      }
    }
  }

  private isReminderStopFieldAllowed(
    targetObject: TargetObject,
    field: string,
  ): boolean {
    if (CONDITION_FIELDS_BY_TARGET[targetObject]?.has(field)) return true;
    // Shift and documentation workflows run against the visit record.
    if (
      targetObject === TargetObject.SHIFT ||
      targetObject === TargetObject.SHIFT_DOCUMENTATION
    ) {
      return CONDITION_FIELDS_BY_TARGET[TargetObject.VISIT].has(field);
    }
    return false;
  }

  private parseScheduleDelayDuration(raw: string, label: string): number {
    const input = raw.trim().toLowerCase();
    if (!input) {
      throw new BadRequestException(
        `Schedule step "${label}" requires a delay duration`,
      );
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
      const ms = unitMs[match[2]];
      return Number.isFinite(amount) && ms ? sum + amount * ms : sum;
    }, 0);

    if (total <= 0) {
      throw new BadRequestException(
        `Schedule step "${label}" delay must be a positive duration`,
      );
    }

    return total;
  }

  private getAllowedEnumValues(
    targetObject: TargetObject,
    triggerType: TriggerType,
    field: string,
  ): string[] | undefined {
    if (targetObject === TargetObject.USER && field === 'status') {
      return triggerType === TriggerType.CREATION
        ? ['INVITED']
        : ['ACTIVE', 'INACTIVE'];
    }

    return ENUM_VALUES_BY_TARGET_FIELD[targetObject]?.[field];
  }

  private normalizeAssigneeUserIds(props: Record<string, unknown>): string[] {
    const raw = props.assigneeUserIds;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
  }

  private normalizeRecipientRoleIds(props: Record<string, unknown>): string[] {
    const allowed = new Set(['ALL_USERS', 'DSP', 'ADMIN', 'CARE_COORDINATOR']);
    const raw = props.recipientRoleIds;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (value): value is string =>
          typeof value === 'string' &&
          value.length > 0 &&
          allowed.has(value.toUpperCase()),
      )
      .map((value) => value.toUpperCase());
  }

  private normalizeRecipientUserIds(props: Record<string, unknown>): string[] {
    const raw = props.recipientUserIds;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
  }

  private async resolveSendMessageRecipientUserIds(
    orgId: string,
    props: Record<string, unknown>,
  ): Promise<string[]> {
    return resolveSendMessageRecipients(
      this.dataSource.getRepository(OrgUser),
      orgId,
      props,
    );
  }

  private async countChatEligibleUsersInOrg(
    orgId: string,
    userIds: string[],
  ): Promise<number> {
    if (userIds.length === 0) return 0;
    return this.dataSource
      .getRepository(OrgUser)
      .createQueryBuilder('ou')
      .innerJoin('ou.user', 'u')
      .innerJoin('u.role', 'r')
      .where('ou.orgId = :orgId', { orgId })
      .andWhere('u.id IN (:...userIds)', { userIds })
      .andWhere('u.deletedAt IS NULL')
      .andWhere('r.slug IN (:...slugs)', {
        slugs: [Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN],
      })
      .getCount();
  }

  private async validateSendMessageStep(
    orgId: string,
    label: string,
    props: Record<string, unknown>,
  ): Promise<void> {
    const message =
      typeof props.message === 'string' ? props.message.trim() : '';
    if (!message) {
      throw new BadRequestException(
        `Send Message step "${label}" requires a message.`,
      );
    }

    const roleIds = this.normalizeRecipientRoleIds(props);
    const userIds = this.normalizeRecipientUserIds(props);
    if (roleIds.length === 0 && userIds.length === 0) {
      throw new BadRequestException(
        `Send Message step "${label}" requires at least one recipient.`,
      );
    }

    if (userIds.length > 0) {
      const inOrg = await this.dataSource
        .getRepository(OrgUser)
        .createQueryBuilder('ou')
        .innerJoin('ou.user', 'u')
        .where('ou.orgId = :orgId', { orgId })
        .andWhere('u.id IN (:...userIds)', { userIds })
        .andWhere('u.deletedAt IS NULL')
        .getCount();
      if (inOrg !== userIds.length) {
        throw new BadRequestException(
          `Send Message step "${label}" includes users that are not available in this organization.`,
        );
      }
      const chatEligible = await this.countChatEligibleUsersInOrg(
        orgId,
        userIds,
      );
      if (chatEligible !== userIds.length) {
        throw new BadRequestException(
          `Send Message step "${label}" includes users that cannot receive chat messages.`,
        );
      }
    }

    const resolved = await this.resolveSendMessageRecipientUserIds(
      orgId,
      props,
    );
    if (resolved.length === 0) {
      throw new BadRequestException(
        `Send Message step "${label}" must resolve to at least one chat-eligible recipient.`,
      );
    }
  }

  private async checkWorkflowHasOutsideRecipients(
    orgId: string,
    steps: { type: StepType; properties?: Record<string, unknown> | null }[],
  ): Promise<boolean> {
    for (const step of steps) {
      if (step.type !== StepType.CREATE_NOTIFICATION) continue;
      const props = step.properties ?? {};

      const templateId =
        typeof props.templateId === 'string' ? props.templateId.trim() : '';
      let isEmail = false;
      if (templateId) {
        const template = await this.dataSource
          .getRepository(NotificationTemplate)
          .findOne({
            where: { id: templateId, orgId, deletedAt: IsNull() },
          });
        if (template) {
          const channels =
            template.channels || (template.channel ? [template.channel] : []);
          isEmail = channels.some((c) => String(c).toLowerCase() === 'email');
        }
      } else {
        isEmail = true;
      }
      if (!isEmail) continue;

      const explicitIds = this.normalizeAssigneeUserIds(props);
      let usersToInspect: { email?: string }[] = [];
      if (explicitIds.length > 0) {
        usersToInspect = await this.dataSource
          .getRepository(User)
          .createQueryBuilder('u')
          .innerJoin(OrgUser, 'ou', 'ou.userId = u.id')
          .where('ou.orgId = :orgId', { orgId })
          .andWhere('u.id IN (:...explicitIds)', { explicitIds })
          .andWhere('u.deletedAt IS NULL')
          .select(['u.email'])
          .getMany();
      } else {
        const assignee =
          typeof props.assignee === 'string'
            ? props.assignee.toUpperCase()
            : '';
        let roleSlugs: string[] = [];
        if (assignee === 'DSP') {
          roleSlugs = [Roles.DSP];
        } else if (assignee === 'CARE_COORDINATOR') {
          roleSlugs = [Roles.CARE_COORDINATOR];
        } else if (assignee === 'ADMIN') {
          roleSlugs = [Roles.ADMIN, Roles.SUPERADMIN];
        }
        if (roleSlugs.length > 0) {
          usersToInspect = await this.dataSource
            .getRepository(User)
            .createQueryBuilder('u')
            .innerJoin(OrgUser, 'ou', 'ou.userId = u.id')
            .innerJoin('u.role', 'r')
            .where('ou.orgId = :orgId', { orgId })
            .andWhere('r.slug IN (:...roleSlugs)', { roleSlugs })
            .andWhere('u.deletedAt IS NULL')
            .select(['u.email'])
            .getMany();
        }
      }

      for (const u of usersToInspect) {
        const email = u.email || '';
        if (email && !email.toLowerCase().endsWith('@rgoregon.com')) {
          return true;
        }
      }
    }
    return false;
  }

  private async countLoginUsersByRole(
    orgId: string,
    roleSlugs: string[],
    candidateIds?: string[],
  ): Promise<number> {
    const qb = this.dataSource
      .getRepository(OrgUser)
      .createQueryBuilder('ou')
      .innerJoin('ou.user', 'u')
      .innerJoin('u.role', 'r')
      .where('ou.orgId = :orgId', { orgId })
      .andWhere('u.deletedAt IS NULL')
      .andWhere('r.slug IN (:...roleSlugs)', { roleSlugs });

    if (candidateIds && candidateIds.length > 0) {
      qb.andWhere('u.id IN (:...candidateIds)', { candidateIds });
    }

    return qb.getCount();
  }

  private async validateAssignmentRelatedRecord(
    orgId: string,
    label: string,
    targetObject: TargetObject,
    field: string,
    relatedId: string,
  ): Promise<void> {
    if (
      field === 'assignedClientId' &&
      (targetObject === TargetObject.USER ||
        targetObject === TargetObject.CARE_COORDINATOR)
    ) {
      const exists = await this.dataSource.getRepository(Patient).count({
        where: { id: relatedId, orgId, deletedAt: IsNull() },
      });
      if (exists === 0) {
        throw new BadRequestException(
          `Update Record step "${label}" needs a valid Client to assign`,
        );
      }
      return;
    }

    if (targetObject === TargetObject.PATIENT && field === 'assignedDspId') {
      const count = await this.dataSource
        .getRepository(OrgUser)
        .createQueryBuilder('ou')
        .innerJoin('ou.user', 'u')
        .innerJoin('u.role', 'r')
        .where('ou.orgId = :orgId', { orgId })
        .andWhere('u.id = :relatedId', { relatedId })
        .andWhere('u.deletedAt IS NULL')
        .andWhere('u.status = :status', { status: UserStatus.ACTIVE })
        .andWhere('r.slug = :role', { role: Roles.DSP })
        .getCount();
      if (count === 0) {
        throw new BadRequestException(
          `Update Record step "${label}" needs an active DSP to assign`,
        );
      }
      return;
    }

    if (
      targetObject === TargetObject.PATIENT &&
      field === 'assignedCareCoordinatorId'
    ) {
      const exists = await this.dataSource
        .getRepository(CareCoordinator)
        .count({
          where: { id: relatedId, orgId, deletedAt: IsNull() },
        });
      if (exists === 0) {
        throw new BadRequestException(
          `Update Record step "${label}" needs a valid Care Coordinator to assign`,
        );
      }
      return;
    }

    throw new BadRequestException(
      `Update Record step "${label}" cannot assign that record for this workflow target`,
    );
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

  private findUpstreamConditionFields(
    steps: {
      type: StepType;
      properties?: Record<string, unknown> | null;
    }[],
    connections: {
      fromStepIndex: number;
      toStepIndex: number;
    }[],
    stepIndex: number,
  ): string[] {
    const incoming = new Map<number, number[]>();
    const fields = new Set<string>();

    for (const connection of connections) {
      incoming.set(connection.toStepIndex, [
        ...(incoming.get(connection.toStepIndex) ?? []),
        connection.fromStepIndex,
      ]);
    }

    const stack = [...(incoming.get(stepIndex) ?? [])];
    const visited = new Set<number>();

    while (stack.length > 0) {
      const currentIndex = stack.pop();
      if (
        currentIndex === undefined ||
        visited.has(currentIndex) ||
        currentIndex < 0 ||
        currentIndex >= steps.length
      ) {
        continue;
      }

      visited.add(currentIndex);
      const step = steps[currentIndex];
      if (step.type === StepType.CONDITION) {
        const field =
          typeof step.properties?.field === 'string'
            ? step.properties.field.trim()
            : '';
        if (field) fields.add(field);
      }

      stack.push(...(incoming.get(currentIndex) ?? []));
    }

    return [...fields];
  }

  private async validateNotificationTemplateAvailability(
    orgId: string,
    targetObject: TargetObject,
    steps: {
      type: StepType;
      properties?: Record<string, unknown> | null;
    }[],
    connections: {
      fromStepIndex: number;
      toStepIndex: number;
    }[],
    stepIndex: number,
    label: string,
    templateId: string,
  ): Promise<void> {
    const template = await this.dataSource
      .getRepository(NotificationTemplate)
      .findOne({
        where: { id: templateId, orgId, isActive: true, deletedAt: IsNull() },
      });

    if (!template) {
      throw new BadRequestException(
        `Create Alert step "${label}" uses an inactive or unavailable notification template`,
      );
    }

    const conditionFields = this.findUpstreamConditionFields(
      steps,
      connections,
      stepIndex,
    );
    const eligibleConditionFields = conditionFields.filter((field) =>
      NOTIFICATION_AVAILABILITY_FIELDS_BY_TARGET[targetObject]?.has(field),
    );
    if (conditionFields.length > 0 && eligibleConditionFields.length === 0) {
      throw new BadRequestException(
        `Create Alert step "${label}" uses a template with a condition field that is not notification-eligible`,
      );
    }

    const availabilityWhere = {
      orgId,
      module: targetObject,
      ...(eligibleConditionFields.length > 0
        ? { field: In(eligibleConditionFields) }
        : {
            field: In([
              ...NOTIFICATION_AVAILABILITY_FIELDS_BY_TARGET[targetObject],
            ]),
          }),
      deletedAt: IsNull(),
    };
    const availabilityRows = await this.dataSource
      .getRepository(NotificationTemplateAvailability)
      .find({
        where: availabilityWhere,
      });

    const isAllowed = availabilityRows.some((row) =>
      row.templateIds.includes(templateId),
    );
    if (!isAllowed) {
      throw new BadRequestException(
        `Create Alert step "${label}" uses a template that is not assigned to this workflow target or condition field`,
      );
    }
  }

  private validateNoSelfBlockingAssignmentCondition(
    targetObject: TargetObject,
    steps: {
      label?: string;
      type: StepType;
      properties?: Record<string, unknown> | null;
    }[],
  ): void {
    const assignmentUpdates = steps
      .filter((step) => step.type === StepType.UPDATE_RECORD)
      .map((step) => {
        const props = step.properties ?? {};
        const field = typeof props.field === 'string' ? props.field : '';
        const value = typeof props.value === 'string' ? props.value : '';
        if (!this.isAssignmentUpdateField(targetObject, field) || !value) {
          return null;
        }
        return {
          field,
          value,
          label: step.label || 'Update Record',
        };
      })
      .filter(
        (item): item is { field: string; value: string; label: string } =>
          item !== null,
      );

    if (assignmentUpdates.length === 0) return;

    for (const step of steps) {
      if (step.type !== StepType.CONDITION) continue;
      const props = step.properties ?? {};
      const field = typeof props.field === 'string' ? props.field : '';
      const operator = typeof props.operator === 'string' ? props.operator : '';
      const value = typeof props.value === 'string' ? props.value : '';
      if (
        !this.isAssignmentUpdateField(targetObject, field) ||
        operator !== 'equals'
      ) {
        continue;
      }

      const matchingUpdate = assignmentUpdates.find(
        (update) => update.field === field && update.value === value,
      );
      if (matchingUpdate) {
        throw new BadRequestException(
          `Condition step "${step.label || 'Condition'}" already requires the same record that "${matchingUpdate.label}" assigns. Remove that condition or change it to Not Equals.`,
        );
      }
    }
  }

  private graphHasReachableAction(
    steps: { type: StepType }[],
    connections: {
      fromStepIndex?: number;
      toStepIndex?: number;
      fromStepId?: string;
      toStepId?: string;
    }[],
  ): boolean {
    const triggerIndex = steps.findIndex(
      (step) => step.type === StepType.TRIGGER,
    );
    if (triggerIndex < 0) return false;

    const actionIndexes = new Set(
      steps
        .map((step, index) =>
          ACTION_STEP_TYPES.includes(step.type) ? index : -1,
        )
        .filter((index) => index >= 0),
    );
    const adjacency = new Map<number, number[]>();
    for (const connection of connections) {
      const from = connection.fromStepIndex;
      const to = connection.toStepIndex;
      if (from === undefined || to === undefined) continue;
      if (!adjacency.has(from)) adjacency.set(from, []);
      adjacency.get(from)!.push(to);
    }

    const visited = new Set<number>();
    const queue = [triggerIndex];
    while (queue.length > 0) {
      const index = queue.shift()!;
      if (visited.has(index)) continue;
      visited.add(index);
      for (const next of adjacency.get(index) ?? []) {
        if (!visited.has(next)) queue.push(next);
      }
    }

    return [...visited].some((index) => actionIndexes.has(index));
  }

  private findDisconnectedStepByIndex(
    steps: { type: StepType; label?: string }[],
    connections: { fromStepIndex?: number; toStepIndex?: number }[],
  ): { type: StepType; label?: string } | null {
    const triggerIndex = steps.findIndex(
      (step) => step.type === StepType.TRIGGER,
    );
    if (triggerIndex < 0) return null;

    const adjacency = new Map<number, number[]>();
    for (const connection of connections) {
      const from = connection.fromStepIndex;
      const to = connection.toStepIndex;
      if (from === undefined || to === undefined) continue;
      if (!adjacency.has(from)) adjacency.set(from, []);
      adjacency.get(from)!.push(to);
    }

    const visited = new Set<number>();
    const queue = [triggerIndex];
    while (queue.length > 0) {
      const index = queue.shift()!;
      if (visited.has(index)) continue;
      visited.add(index);
      for (const next of adjacency.get(index) ?? []) {
        if (!visited.has(next)) queue.push(next);
      }
    }

    return (
      steps.find(
        (step, index) => index !== triggerIndex && !visited.has(index),
      ) ?? null
    );
  }

  private findDanglingScheduleStepByIndex(
    steps: { type: StepType; label?: string }[],
    connections: { fromStepIndex?: number }[],
  ): { type: StepType; label?: string } | null {
    return (
      steps.find(
        (step, index) =>
          step.type === StepType.SCHEDULE &&
          !connections.some((connection) => connection.fromStepIndex === index),
      ) ?? null
    );
  }

  private hasUpstreamAssignGroupStep(
    steps: { type: StepType }[],
    connections: { fromStepIndex?: number; toStepIndex?: number }[],
    stepIndex: number,
  ): boolean {
    const incoming = new Map<number, number[]>();
    for (const connection of connections) {
      const from = connection.fromStepIndex;
      const to = connection.toStepIndex;
      if (from === undefined || to === undefined) continue;
      incoming.set(to, [...(incoming.get(to) ?? []), from]);
    }

    const stack = [...(incoming.get(stepIndex) ?? [])];
    const visited = new Set<number>();

    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined || visited.has(current)) continue;
      visited.add(current);

      if (steps[current]?.type === StepType.ASSIGN_GROUP) return true;
      stack.push(...(incoming.get(current) ?? []));
    }

    return false;
  }

  private findAssignGroupWithoutReachableAssigneeStep(
    steps: { type: StepType; label?: string }[],
    connections: { fromStepIndex?: number; toStepIndex?: number }[],
  ): { type: StepType; label?: string } | null {
    // Build adjacency map for reachability check
    const outgoing = new Map<number, number[]>();
    for (const connection of connections) {
      const from = connection.fromStepIndex;
      const to = connection.toStepIndex;
      if (from === undefined || to === undefined) continue;
      outgoing.set(from, [...(outgoing.get(from) ?? []), to]);
    }

    return (
      steps.find((step, index) => {
        if (step.type !== StepType.ASSIGN_GROUP) return false;

        // Check if there's a reachable path to any step that can use assigned groups
        const visited = new Set<number>();
        const queue = [index];

        while (queue.length > 0) {
          const current = queue.shift()!;
          if (visited.has(current)) continue;
          visited.add(current);

          const targets = outgoing.get(current) ?? [];
          for (const targetIndex of targets) {
            const nextType = steps[targetIndex]?.type;
            if (
              nextType === StepType.CREATE_NOTIFICATION ||
              (nextType !== undefined && isCreateTaskStepType(nextType))
            ) {
              // Found reachable assignee step
              return false;
            }
            queue.push(targetIndex);
          }
        }

        // No reachable assignee step found
        return true;
      }) ?? null
    );
  }

  private validateOutgoingConnectionRules(
    steps: { label?: string; type: StepType }[],
    connections: {
      fromStepIndex?: number;
      toStepIndex?: number;
      label?: string;
    }[],
  ): void {
    const outgoing = new Map<
      number,
      { toStepIndex: number; label?: string }[]
    >();

    for (const connection of connections) {
      const fromStepIndex = connection.fromStepIndex;
      const toStepIndex = connection.toStepIndex;
      if (fromStepIndex === undefined || toStepIndex === undefined) continue;
      outgoing.set(fromStepIndex, [
        ...(outgoing.get(fromStepIndex) ?? []),
        { toStepIndex, label: connection.label },
      ]);
    }

    for (const [index, step] of steps.entries()) {
      const nextConnections = outgoing.get(index) ?? [];
      const label = step.label || `Step ${index + 1}`;

      if (step.type !== StepType.CONDITION && nextConnections.length > 1) {
        throw new BadRequestException(
          `Step "${label}" can connect to only one next step`,
        );
      }

      if (step.type === StepType.CONDITION) {
        if (nextConnections.length === 0) {
          throw new BadRequestException(
            `Condition step "${label}" must connect to at least one branch`,
          );
        }
        if (nextConnections.length > 2) {
          throw new BadRequestException(
            `Condition step "${label}" supports only TRUE/FALSE branches`,
          );
        }
        if (nextConnections.length === 2) {
          const labels = nextConnections.map((connection) =>
            String(connection.label ?? '')
              .trim()
              .toUpperCase(),
          );
          if (labels.some((branchLabel) => branchLabel.length === 0)) {
            throw new BadRequestException(
              `Condition step "${label}" requires TRUE/FALSE labels when two branches are connected`,
            );
          }
          if (
            labels.some(
              (branchLabel) =>
                branchLabel !== 'TRUE' && branchLabel !== 'FALSE',
            )
          ) {
            throw new BadRequestException(
              `Condition step "${label}" can use only TRUE/FALSE branch labels`,
            );
          }
          if (new Set(labels).size !== labels.length) {
            throw new BadRequestException(
              `Condition step "${label}" cannot have duplicate branch labels`,
            );
          }
        }
      }
    }
  }

  private toIndexedConnections(
    steps: { id?: string }[],
    connections: {
      fromStepId?: string;
      toStepId?: string;
      label?: string | null;
    }[],
  ): { fromStepIndex: number; toStepIndex: number; label?: string }[] {
    const indexById = new Map(
      steps.map((step, index) => [step.id, index] as const),
    );
    const indexed: {
      fromStepIndex: number;
      toStepIndex: number;
      label?: string;
    }[] = [];
    for (const connection of connections) {
      const fromStepIndex = indexById.get(connection.fromStepId);
      const toStepIndex = indexById.get(connection.toStepId);
      if (fromStepIndex === undefined || toStepIndex === undefined) continue;

      const label = connection.label?.trim();
      indexed.push({
        fromStepIndex,
        toStepIndex,
        ...(label ? { label } : {}),
      });
    }
    return indexed;
  }

  private async validateWorkflowDefinition(
    orgId: string,
    targetObject: TargetObject,
    triggerType: TriggerType,
    steps: {
      label?: string;
      type: StepType;
      properties?: Record<string, unknown> | null;
    }[],
    connections: {
      fromStepIndex: number;
      toStepIndex: number;
      label?: string;
    }[],
  ): Promise<void> {
    if (!SUPPORTED_TRIGGERS_BY_TARGET[targetObject]?.has(triggerType)) {
      throw new BadRequestException(
        `${targetObject} does not support ${triggerType} workflows`,
      );
    }

    this.validateScheduleSteps(
      steps.map((step) => ({
        label: step.label ?? 'Step',
        type: step.type,
        properties: step.properties,
      })),
    );

    this.validateOutgoingConnectionRules(steps, connections);

    if (!this.graphHasReachableAction(steps, connections)) {
      throw new BadRequestException(
        'Workflow must include a Trigger step connected to at least one action step',
      );
    }

    const disconnectedStep = this.findDisconnectedStepByIndex(
      steps,
      connections,
    );
    if (disconnectedStep) {
      throw new BadRequestException(
        `Step "${disconnectedStep.label || 'Step'}" must be connected from the trigger`,
      );
    }

    const danglingSchedule = this.findDanglingScheduleStepByIndex(
      steps,
      connections,
    );
    if (danglingSchedule) {
      throw new BadRequestException(
        `Schedule step "${danglingSchedule.label || 'Schedule'}" must be connected to a next action step`,
      );
    }

    const assignGroupWithoutAssigneeStep =
      this.findAssignGroupWithoutReachableAssigneeStep(steps, connections);
    if (assignGroupWithoutAssigneeStep) {
      throw new BadRequestException(
        `Assign Group step "${assignGroupWithoutAssigneeStep.label || 'Assign Group'}" must be connected to a Create Alert or Create Task step`,
      );
    }

    this.validateNoSelfBlockingAssignmentCondition(targetObject, steps);

    for (const [index, step] of steps.entries()) {
      const label = step.label || `Step ${index + 1}`;
      const props = step.properties ?? {};

      if (step.type === StepType.CONDITION) {
        const field = typeof props.field === 'string' ? props.field : '';
        const operator =
          typeof props.operator === 'string' ? props.operator : '';
        const unary = operator === 'is_empty' || operator === 'is_not_empty';
        if (!field || !operator) {
          throw new BadRequestException(
            `Condition step "${label}" requires a field and operator`,
          );
        }
        if (!CONDITION_OPERATORS.has(operator)) {
          throw new BadRequestException(
            `Condition step "${label}" uses an unsupported operator`,
          );
        }
        if (!CONDITION_FIELDS_BY_TARGET[targetObject]?.has(field)) {
          throw new BadRequestException(
            `Condition step "${label}" uses a field that is not available for ${targetObject}`,
          );
        }
        if (
          this.isAssignmentUpdateField(targetObject, field) &&
          !ASSIGNMENT_CONDITION_OPERATORS.has(operator)
        ) {
          throw new BadRequestException(
            `Condition step "${label}" uses an operator that is not valid for assignment fields`,
          );
        }
        if (!unary && (props.value === undefined || props.value === '')) {
          throw new BadRequestException(
            `Condition step "${label}" requires a value`,
          );
        }
        const enumValues = this.getAllowedEnumValues(
          targetObject,
          triggerType,
          field,
        );
        if (enumValues && !unary && !enumValues.includes(String(props.value))) {
          throw new BadRequestException(
            `Condition step "${label}" has a value that is not valid for ${field}`,
          );
        }
      }

      if (step.type === StepType.UPDATE_RECORD) {
        if (triggerType === TriggerType.DELETION) {
          throw new BadRequestException(
            'Update Record steps are not allowed for deletion workflows.',
          );
        }
        const field = typeof props.field === 'string' ? props.field : '';
        if (!field || !UPDATABLE_WORKFLOW_FIELDS[targetObject]?.has(field)) {
          throw new BadRequestException(
            `Update Record step "${label}" uses a field that cannot be updated for this workflow target`,
          );
        }
        if (this.isAssignmentUpdateField(targetObject, field)) {
          const relatedId =
            typeof props.value === 'string' ? props.value.trim() : '';
          if (!relatedId) {
            throw new BadRequestException(
              `Update Record step "${label}" needs a selected record to assign`,
            );
          }
          await this.validateAssignmentRelatedRecord(
            orgId,
            label,
            targetObject,
            field,
            relatedId,
          );
          continue;
        }
        if (props.value === undefined || props.value === '') {
          throw new BadRequestException(
            `Update Record step "${label}" requires a new value`,
          );
        }
      }

      if (step.type === StepType.SCHEDULE) {
        const stopError = validateReminderStopConfig(props);
        if (stopError) {
          throw new BadRequestException(
            `Schedule step "${label}" ${stopError}`,
          );
        }
        const stopConfig = getReminderStopConfig(props);
        if (
          stopConfig.stopCondition ===
            ReminderStopCondition.UNTIL_FIELD_FILLED &&
          stopConfig.stopField &&
          !this.isReminderStopFieldAllowed(targetObject, stopConfig.stopField)
        ) {
          throw new BadRequestException(
            `Schedule step "${label}" stop field is not available for this workflow target`,
          );
        }
        const overrideError = validateTagOverrides(props.tagOverrides);
        if (overrideError) {
          throw new BadRequestException(
            `Schedule step "${label}" ${overrideError}`,
          );
        }
      }

      if (step.type === StepType.ASSIGN_GROUP) {
        if (!props.groupId) {
          throw new BadRequestException(
            `Assign Group step "${label}" requires a group`,
          );
        }
      }

      if (step.type === StepType.CREATE_NOTIFICATION) {
        const assignee =
          typeof props.assignee === 'string'
            ? props.assignee.toUpperCase()
            : '';
        const explicitIds = this.normalizeAssigneeUserIds(props);
        if (!assignee) {
          throw new BadRequestException(
            `Create Alert step "${label}" requires an assignee`,
          );
        }
        const templateId =
          typeof props.templateId === 'string' ? props.templateId.trim() : '';
        const title = typeof props.title === 'string' ? props.title.trim() : '';
        const message =
          typeof props.message === 'string' ? props.message.trim() : '';
        if (templateId) {
          await this.validateNotificationTemplateAvailability(
            orgId,
            targetObject,
            steps,
            connections,
            index,
            label,
            templateId,
          );
        }
        const overrideError = validateTagOverrides(props.tagOverrides);
        if (overrideError) {
          throw new BadRequestException(
            `Create Alert step "${label}" ${overrideError}`,
          );
        }
        for (const override of normalizeTagOverrides(props.tagOverrides)) {
          if (!override.templateId) continue;
          await this.validateNotificationTemplateAvailability(
            orgId,
            targetObject,
            steps,
            connections,
            index,
            label,
            override.templateId,
          );
        }
        if (!templateId && !title) {
          throw new BadRequestException(
            `Create Alert step "${label}" requires an alert title`,
          );
        }
        if (!templateId && !message) {
          throw new BadRequestException(
            `Create Alert step "${label}" requires an alert message`,
          );
        }

        if (
          assignee === 'DSP' &&
          targetObject !== TargetObject.USER &&
          targetObject !== TargetObject.VISIT &&
          explicitIds.length === 0
        ) {
          throw new BadRequestException(
            `Create Alert step "${label}" can notify DSP only for DSP or Shift workflows unless specific users are selected`,
          );
        }

        if (assignee === ASSIGNED_GROUP_ASSIGNEE) {
          if (!this.hasUpstreamAssignGroupStep(steps, connections, index)) {
            throw new BadRequestException(
              `Create Alert step "${label}" can use Assigned Group only after an Assign Group step`,
            );
          }
          continue;
        }

        if (explicitIds.length > 0) {
          const roleSlugs =
            assignee === 'DSP'
              ? [Roles.DSP]
              : assignee === 'CARE_COORDINATOR'
                ? [Roles.CARE_COORDINATOR]
                : [Roles.ADMIN, Roles.SUPERADMIN];
          const count = await this.countLoginUsersByRole(
            orgId,
            roleSlugs,
            explicitIds,
          );
          if (count !== explicitIds.length) {
            throw new BadRequestException(
              `Create Alert step "${label}" includes users that cannot receive ${assignee} alerts`,
            );
          }
        } else if (assignee === 'CARE_COORDINATOR') {
          const count = await this.countLoginUsersByRole(orgId, [
            Roles.CARE_COORDINATOR,
          ]);
          if (count === 0) {
            throw new BadRequestException(
              `Create Alert step "${label}" requires login-enabled Care Coordinator users`,
            );
          }
        }
      }

      if (isCreateTaskStepType(step.type)) {
        const assigneeRaw =
          typeof props.assignee === 'string' ? props.assignee.trim() : '';
        const assignee = assigneeRaw.toUpperCase();
        const directGroupId = extractDirectGroupAssigneeId(assigneeRaw, props);
        const explicitIds = this.normalizeAssigneeUserIds(props);
        if (!assignee) {
          throw new BadRequestException(
            `Create Task step "${label}" requires an assignee`,
          );
        }
        if (!CREATE_TASK_ASSIGNEES.has(assignee) && !directGroupId) {
          throw new BadRequestException(
            `Create Task step "${label}" uses an unsupported assignee`,
          );
        }
        if (
          assignee === ASSIGNED_GROUP_ASSIGNEE &&
          !this.hasUpstreamAssignGroupStep(steps, connections, index)
        ) {
          throw new BadRequestException(
            `Create Task step "${label}" can use Assigned Group only after an Assign Group step`,
          );
        }
        if (
          (assignee === ASSIGNED_GROUP_ASSIGNEE || !!directGroupId) &&
          explicitIds.length > 0
        ) {
          throw new BadRequestException(
            `Create Task step "${label}" cannot set specific users when assignee is a group`,
          );
        }
        if (assignee === DIRECT_GROUP_ASSIGNEE && !directGroupId) {
          throw new BadRequestException(
            `Create Task step "${label}" requires selecting a group`,
          );
        }

        const title = typeof props.title === 'string' ? props.title.trim() : '';
        if (!title) {
          throw new BadRequestException(
            `Create Task step "${label}" requires a task title`,
          );
        }

        if (props.priority !== undefined) {
          const priority =
            typeof props.priority === 'string'
              ? props.priority.toLowerCase()
              : '';
          if (!ACTION_ITEM_PRIORITIES.has(priority)) {
            throw new BadRequestException(
              `Create Task step "${label}" uses an unsupported priority`,
            );
          }
        }

        if (props.taskType !== undefined) {
          if (
            !Object.values(DSPTaskType).includes(props.taskType as DSPTaskType)
          ) {
            throw new BadRequestException(
              `Create Task step "${label}" uses an unsupported taskType: ${JSON.stringify(props.taskType)}`,
            );
          }
        }

        if (
          props.requiresVerification !== undefined &&
          typeof props.requiresVerification !== 'boolean'
        ) {
          throw new BadRequestException(
            `Create Task step "${label}" requiresVerification must be a boolean`,
          );
        }

        if (explicitIds.length > 0 && !directGroupId) {
          const roleSlugs =
            assignee === 'DSP'
              ? [Roles.DSP]
              : assignee === 'CARE_COORDINATOR'
                ? [Roles.CARE_COORDINATOR]
                : assignee === 'SUPERADMIN'
                  ? [Roles.SUPERADMIN]
                  : [Roles.ADMIN, Roles.SUPERADMIN];
          const count = await this.countLoginUsersByRole(
            orgId,
            roleSlugs,
            explicitIds,
          );
          if (count !== explicitIds.length) {
            throw new BadRequestException(
              `Create Task step "${label}" includes users that cannot receive ${assignee} tasks`,
            );
          }
        }
      }

      if (step.type === StepType.ASSIGN_FORMS) {
        if (
          triggerType !== TriggerType.CREATION ||
          targetObject !== TargetObject.PATIENT
        ) {
          throw new BadRequestException(
            `Assign Forms step "${label}" is available only for Client Creation workflows`,
          );
        }

        const templateId =
          typeof props.templateId === 'string'
            ? props.templateId.trim()
            : Array.isArray(props.templateIds)
              ? String(props.templateIds[0] ?? '').trim()
              : '';
        if (!templateId) {
          throw new BadRequestException(
            `Assign Forms step "${label}" requires selecting a form`,
          );
        }

        const template = await this.formTemplateRepository.findOne({
          where: {
            id: templateId,
            orgId,
            status: FormTemplateStatus.PUBLISHED,
            deletedAt: IsNull(),
          },
          select: ['id', 'templateType'],
        });
        if (!template) {
          throw new BadRequestException(
            `Assign Forms step "${label}" includes an invalid form`,
          );
        }

        if (template.templateType !== FormTemplateType.GENERIC_FORM) {
          throw new BadRequestException(
            `Assign Forms step "${label}" supports only Generic Form templates`,
          );
        }

        const assignToAssociatedDsps = getAssignToAssociatedDsps(props);
        if (assignToAssociatedDsps) {
          continue;
        }

        const assigneeRoles = normalizeAssignFormsAssigneeRoles(props);
        if (assigneeRoles.length === 0) {
          throw new BadRequestException(
            `Assign Forms step "${label}" requires at least one assignee user type`,
          );
        }

        const assigneeSelections =
          normalizeAssignFormsAssigneeSelections(props);
        for (const role of assigneeRoles) {
          const selections = assigneeSelections[role] ?? [];
          if (selections.length === 0) {
            throw new BadRequestException(
              `Assign Forms step "${label}" requires assignee selections for ${role}`,
            );
          }

          const specificIds = selections.filter(
            (id) => id !== WORKFLOW_ASSIGN_FORMS_ALL,
          );
          if (specificIds.length === 0) continue;

          const count = await countValidAssignFormsRecipientUserIds(
            this.dataSource.getRepository(OrgUser),
            orgId,
            role,
            specificIds,
          );
          if (count !== specificIds.length) {
            throw new BadRequestException(
              `Assign Forms step "${label}" includes invalid users for ${role}`,
            );
          }
        }
      }

      if (step.type === StepType.SEND_MESSAGE) {
        await this.validateSendMessageStep(orgId, label, props);
      }
    }
  }

  private buildRetrySkipMetadata(failedLog: WorkflowLog): {
    skipStepIds: Set<string>;
    priorStepMetaByStepId: Map<string, { haltBranch?: boolean }>;
  } {
    const raw = failedLog.stepResults;
    const skipStepIds = new Set<string>();
    const priorStepMetaByStepId = new Map<string, { haltBranch?: boolean }>();
    if (!Array.isArray(raw)) {
      return { skipStepIds, priorStepMetaByStepId };
    }
    for (const item of raw) {
      if (
        item &&
        typeof item === 'object' &&
        'stepId' in item &&
        typeof item.stepId === 'string'
      ) {
        const stepId = item.stepId;
        skipStepIds.add(stepId);
        const haltBranch = (item as { haltBranch?: boolean }).haltBranch;
        priorStepMetaByStepId.set(stepId, {
          ...(haltBranch !== undefined ? { haltBranch } : {}),
        });
      }
    }
    return { skipStepIds, priorStepMetaByStepId };
  }

  async create(dto: CreateWorkflowDto, user: AuthTokenPayload) {
    const steps = dto.steps ?? [];
    const connections = dto.connections ?? [];
    await this.validateWorkflowDefinition(
      user.org_id!,
      dto.targetObject,
      dto.triggerType,
      steps,
      connections,
    );

    const saved = await this.dataSource.transaction(async (manager) => {
      const informationLeavingOrg =
        await this.checkWorkflowHasOutsideRecipients(user.org_id!, steps);
      const wf = manager.create(Workflow, {
        name: dto.name,
        description: dto.description ?? null,
        targetObject: dto.targetObject,
        triggerType: dto.triggerType,
        cronExpression: dto.cronExpression ?? null,
        orgId: user.org_id!,
        status: WorkflowStatus.DRAFT,
        createdBy: user.id,
        updatedBy: user.id,
        informationLeavingOrg,
      });
      const workflow = await manager.save(wf);

      const stepEntities = steps.map((s, i) =>
        manager.create(WorkflowStep, {
          workflowId: workflow.id,
          type: s.type,
          label: s.label,
          positionX: s.positionX,
          positionY: s.positionY,
          properties: s.properties ?? null,
          sortOrder: s.sortOrder ?? i,
        }),
      );
      const savedSteps = await manager.save(stepEntities);

      if (connections.length > 0) {
        const connEntities = connections.map((c) => {
          const from = savedSteps[c.fromStepIndex];
          const to = savedSteps[c.toStepIndex];
          if (!from || !to) {
            throw new BadRequestException('Invalid connection step index');
          }
          return manager.create(WorkflowConnection, {
            workflowId: workflow.id,
            fromStepId: from.id,
            toStepId: to.id,
            label: c.label ?? null,
          });
        });
        await manager.save(connEntities);
      }

      return workflow;
    });

    await this.activityLogger.success(ACTIVITY_LOGS.CREATE_WORKFLOW, {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Workflow',
      description: `Workflow "${saved.name}" created`,
    });

    return successResponse({ id: saved.id }, 'Workflow created successfully');
  }

  async findAll(
    user: AuthTokenPayload,
    params: CommonPaginationOptionType & {
      options?: {
        page?: number;
        limit?: number;
        search?: string;
        sortColumn?: string;
        sortOrder?: string;
      };
      targetObject?: string;
      triggerType?: string;
      status?: string;
    },
  ) {
    const {
      options: {
        page = 1,
        limit = 10,
        search = '',
        sortColumn = 'createdAt',
        sortOrder = 'DESC',
      } = {},
      targetObject,
      triggerType,
      status,
    } = params;

    const skip = (page - 1) * limit;

    const qb = this.workflowRepository
      .createQueryBuilder('wf')
      .where('wf.orgId = :orgId', { orgId: user.org_id })
      .andWhere('wf.deletedAt IS NULL');

    if (search) {
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('wf.name ILIKE :search', { search: `%${search}%` })
            .orWhere('wf.description ILIKE :search', { search: `%${search}%` });
        }),
      );
    }

    if (targetObject && targetObject !== 'all') {
      qb.andWhere('wf.targetObject = :targetObject', { targetObject });
    }
    if (triggerType && triggerType !== 'all') {
      qb.andWhere('wf.triggerType = :triggerType', { triggerType });
    }
    if (status && status !== 'all') {
      qb.andWhere('wf.status = :status', { status });
    }

    const validSortColumns: Record<string, string> = {
      name: 'wf.name',
      status: 'wf.status',
      createdAt: 'wf.createdAt',
      updatedAt: 'wf.updatedAt',
      targetObject: 'wf.targetObject',
      triggerType: 'wf.triggerType',
    };
    const orderColumn = validSortColumns[sortColumn] || 'wf.createdAt';
    const order: 'ASC' | 'DESC' =
      String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    qb.orderBy(orderColumn, order);

    const total = await qb.getCount();
    const rows = await qb.skip(skip).take(limit).getMany();

    return successResponse(
      {
        rows,
        total,
        page,
        limit,
        hasMore: skip + rows.length < total,
      },
      'Workflows fetched successfully',
    );
  }

  async findOne(id: string, orgId?: string) {
    const qb = this.workflowRepository
      .createQueryBuilder('wf')
      .leftJoinAndSelect('wf.steps', 'step')
      .leftJoinAndSelect('wf.connections', 'conn')
      .where('wf.id = :id', { id })
      .andWhere('wf.deletedAt IS NULL')
      .orderBy('step.sortOrder', 'ASC');

    if (orgId) {
      qb.andWhere('wf.orgId = :orgId', { orgId });
    }

    const workflow = await qb.getOne();
    if (!workflow) {
      throw new NotFoundException('Workflow not found');
    }

    return successResponse(workflow, 'Workflow fetched successfully');
  }

  async update(id: string, dto: UpdateWorkflowDto, user: AuthTokenPayload) {
    const existing = await this.workflowRepository.findOne({
      where: { id, orgId: user.org_id!, deletedAt: IsNull() },
      relations: ['steps', 'connections'],
    });
    if (!existing) {
      throw new NotFoundException('Workflow not found');
    }

    const steps = dto.steps ?? [];
    const connections = dto.connections ?? [];
    if (dto.steps !== undefined) {
      await this.validateWorkflowDefinition(
        user.org_id!,
        dto.targetObject ?? existing.targetObject,
        dto.triggerType ?? existing.triggerType,
        steps,
        connections,
      );
    } else if (
      dto.targetObject !== undefined ||
      dto.triggerType !== undefined
    ) {
      await this.validateWorkflowDefinition(
        user.org_id!,
        dto.targetObject ?? existing.targetObject,
        dto.triggerType ?? existing.triggerType,
        existing.steps ?? [],
        this.toIndexedConnections(
          existing.steps ?? [],
          existing.connections ?? [],
        ),
      );
    }

    const stepsForEvaluation =
      dto.steps !== undefined ? steps : (existing.steps ?? []);
    const informationLeavingOrg = await this.checkWorkflowHasOutsideRecipients(
      user.org_id!,
      stepsForEvaluation,
    );

    await this.dataSource.transaction(async (manager) => {
      const scalarPatch: Record<string, unknown> = {
        updatedBy: user.id,
        informationLeavingOrg,
      };
      if (dto.name !== undefined) scalarPatch.name = dto.name;
      if (dto.description !== undefined)
        scalarPatch.description = dto.description ?? null;
      if (dto.targetObject !== undefined)
        scalarPatch.targetObject = dto.targetObject;
      if (dto.triggerType !== undefined)
        scalarPatch.triggerType = dto.triggerType;
      if (dto.cronExpression !== undefined)
        scalarPatch.cronExpression = dto.cronExpression ?? null;

      await manager.update(Workflow, id, scalarPatch);

      if (dto.steps !== undefined) {
        await manager.delete(WorkflowConnection, { workflowId: id });
        await manager.delete(WorkflowStep, { workflowId: id });

        const stepEntities = steps.map((s, i) =>
          manager.create(WorkflowStep, {
            workflowId: id,
            type: s.type,
            label: s.label,
            positionX: s.positionX,
            positionY: s.positionY,
            properties: s.properties ?? null,
            sortOrder: s.sortOrder ?? i,
          }),
        );
        const savedSteps = await manager.save(stepEntities);

        if (connections.length > 0) {
          const connEntities = connections.map((c) => {
            const from = savedSteps[c.fromStepIndex];
            const to = savedSteps[c.toStepIndex];
            if (!from || !to) {
              throw new BadRequestException('Invalid connection step index');
            }
            return manager.create(WorkflowConnection, {
              workflowId: id,
              fromStepId: from.id,
              toStepId: to.id,
              label: c.label ?? null,
            });
          });
          await manager.save(connEntities);
        }
      }
    });

    await this.activityLogger.success(ACTIVITY_LOGS.UPDATE_WORKFLOW, {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Workflow',
      description: `Workflow updated`,
    });

    return successResponse({ id }, 'Workflow updated successfully');
  }

  async updateStatus(
    id: string,
    dto: UpdateWorkflowStatusDto,
    user: AuthTokenPayload,
  ) {
    const workflow = await this.workflowRepository.findOne({
      where: { id, orgId: user.org_id!, deletedAt: IsNull() },
      relations: ['steps', 'connections'],
    });
    if (!workflow) {
      throw new NotFoundException('Workflow not found');
    }

    if (dto.status === WorkflowStatus.ACTIVE) {
      await this.validateWorkflowDefinition(
        user.org_id!,
        workflow.targetObject,
        workflow.triggerType,
        workflow.steps ?? [],
        this.toIndexedConnections(
          workflow.steps ?? [],
          workflow.connections ?? [],
        ),
      );

      if (
        !this.hasTriggerAndReachableAction(
          workflow.steps ?? [],
          workflow.connections ?? [],
        )
      ) {
        throw new BadRequestException(
          'Cannot activate: workflow must include a Trigger step connected to at least one action step',
        );
      }

      const danglingSchedule = this.findDanglingScheduleStep(
        workflow.steps ?? [],
        workflow.connections ?? [],
      );
      if (danglingSchedule) {
        throw new BadRequestException(
          `Cannot activate: schedule step "${danglingSchedule.label || 'Schedule'}" ` +
            'must be connected to a next action step',
        );
      }
    }

    await this.workflowRepository.update(id, {
      status: dto.status,
      updatedBy: user.id,
    });

    const logKey =
      dto.status === WorkflowStatus.ACTIVE
        ? ACTIVITY_LOGS.ACTIVATE_WORKFLOW
        : dto.status === WorkflowStatus.INACTIVE
          ? ACTIVITY_LOGS.DEACTIVATE_WORKFLOW
          : ACTIVITY_LOGS.UPDATE_WORKFLOW;
    await this.activityLogger.success(logKey, {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Workflow',
      description: `Workflow status set to ${dto.status}`,
    });

    return successResponse({ id, status: dto.status }, 'Status updated');
  }

  async remove(id: string, user: AuthTokenPayload) {
    const workflow = await this.workflowRepository.findOne({
      where: { id, orgId: user.org_id!, deletedAt: IsNull() },
    });
    if (!workflow) {
      throw new NotFoundException('Workflow not found');
    }

    await this.workflowRepository.update(id, {
      deletedAt: new Date(),
      deletedBy: user.id,
    });

    await this.activityLogger.success(ACTIVITY_LOGS.DELETE_WORKFLOW, {
      actorUserId: user.id,
      orgId: user.org_id,
      resource: 'Workflow',
      description: `Workflow "${workflow.name}" deleted`,
    });

    return successResponse({ id }, 'Workflow deleted successfully');
  }

  async getLogs(
    id: string,
    user: AuthTokenPayload,
    params: CommonPaginationOptionType & {
      options?: { page?: number; limit?: number };
    },
  ) {
    const workflow = await this.workflowRepository.findOne({
      where: { id, orgId: user.org_id!, deletedAt: IsNull() },
    });
    if (!workflow) {
      throw new NotFoundException('Workflow not found');
    }

    const { options: { page = 1, limit = 10 } = {}, status: logStatus } =
      params;
    const skip = (page - 1) * limit;

    const qb = this.workflowLogRepository
      .createQueryBuilder('log')
      .where('log.workflowId = :workflowId', { workflowId: id })
      .orderBy('log.triggeredAt', 'DESC')
      .skip(skip)
      .take(limit);

    if (logStatus && String(logStatus) !== 'all') {
      qb.andWhere('log.status = :logStatus', { logStatus: String(logStatus) });
    }

    const [rows, total] = await qb.getManyAndCount();

    return successResponse(
      { rows, total, page, limit, hasMore: skip + rows.length < total },
      'Workflow logs fetched',
    );
  }

  async testRun(
    id: string,
    user: AuthTokenPayload,
    context: WorkflowExecutionContext,
  ) {
    const { data: workflow } = await this.findOne(id, user.org_id);
    const log = await this.workflowEngine.executeWorkflow(
      workflow as Workflow,
      context,
      {
        orgId: user.org_id!,
        persistLog: true,
      },
    );
    return successResponse(log, 'Test run completed');
  }

  async retryFromLog(
    workflowId: string,
    logId: string,
    user: AuthTokenPayload,
  ) {
    const failedLog = await this.workflowLogRepository.findOne({
      where: { id: logId, workflowId },
    });
    if (!failedLog || failedLog.orgId !== user.org_id) {
      throw new NotFoundException('Workflow log not found');
    }
    if (failedLog.status !== (WorkflowLogStatus.FAILED as string)) {
      throw new BadRequestException('Only failed runs can be retried');
    }

    const { data: workflow } = await this.findOne(workflowId, user.org_id);
    const { skipStepIds, priorStepMetaByStepId } =
      this.buildRetrySkipMetadata(failedLog);

    const context = (failedLog.triggerContext ??
      {}) as WorkflowExecutionContext;

    const log = await this.workflowEngine.executeWorkflow(
      workflow as Workflow,
      context,
      {
        orgId: user.org_id,
        persistLog: true,
        skipStepIds,
        priorStepMetaByStepId,
      },
    );
    return successResponse(log, 'Workflow retry completed');
  }
}
