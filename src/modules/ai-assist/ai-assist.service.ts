import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { Roles, SHIFT_STATUS } from '@common/constants';
import { successResponse } from '@common/utils';
import {
  ActionItem,
  ActionItemType,
  ActionItemStatus,
  TaskSource,
} from '@modules/action-item/entities/action-item.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { ShiftCarePlanSnapshot } from '@modules/shift-care-plan/entities/shift-care-plan-snapshot.entity';
import { ShiftEvidence } from '@modules/shift-evidence/entities/shift-evidence.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { VisitService } from '@modules/visit/visit.service';
import { ListAiActivityDto } from './dto/list-activity.dto';
import { ListAiQueueDto } from './dto/list-queue.dto';
import {
  AiSuggestion,
  AiSuggestionStatus,
  AiSuggestionType,
} from './entities/ai-suggestion.entity';
import {
  AiSuggestionEvent,
  AiSuggestionEventType,
} from './entities/ai-suggestion-event.entity';
import {
  documentationStatusLabel,
  toActivityItemDto,
  toEvidenceSourceDto,
  toQueueItemDto,
  toSuggestionDetailDto,
} from './mappers/ai-assist.mapper';
import { ShiftSummaryClient } from './shift-summary.client';
import { IncidentCreationService } from './incident-creation.service';
import type { IncidentPayload } from '@modules/visit/visit-ai-incident.util';

const ACTIVE_QUEUE_STATUSES = [
  AiSuggestionStatus.AWAITING_REVIEW,
  AiSuggestionStatus.UNRESOLVED,
  AiSuggestionStatus.IN_REVIEW,
];

const TERMINAL_STATUSES = [
  AiSuggestionStatus.ACCEPTED,
  AiSuggestionStatus.EDITED_ACCEPTED,
  AiSuggestionStatus.REJECTED,
];

const REVIEWABLE_STATUSES = [
  AiSuggestionStatus.AWAITING_REVIEW,
  AiSuggestionStatus.UNRESOLVED,
  AiSuggestionStatus.IN_REVIEW,
];

const OPEN_INCIDENT_STATUSES = [
  AiSuggestionStatus.AWAITING_REVIEW,
  AiSuggestionStatus.IN_REVIEW,
];

const INCIDENT_REVIEWABLE_STATUSES = [
  AiSuggestionStatus.AWAITING_REVIEW,
  AiSuggestionStatus.IN_REVIEW,
];

const PG_UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  const record = error as { code?: string; driverError?: { code?: string } };
  return (
    record?.code === PG_UNIQUE_VIOLATION ||
    record?.driverError?.code === PG_UNIQUE_VIOLATION
  );
}

@Injectable()
export class AiAssistService {
  private readonly logger = new Logger(AiAssistService.name);

  constructor(
    @InjectRepository(AiSuggestion)
    private readonly suggestionRepository: Repository<AiSuggestion>,
    @InjectRepository(AiSuggestionEvent)
    private readonly eventRepository: Repository<AiSuggestionEvent>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(ShiftCarePlanItem)
    private readonly shiftCarePlanItemRepository: Repository<ShiftCarePlanItem>,
    @InjectRepository(ShiftCarePlanSnapshot)
    private readonly snapshotRepository: Repository<ShiftCarePlanSnapshot>,
    @InjectRepository(ShiftEvidence)
    private readonly shiftEvidenceRepository: Repository<ShiftEvidence>,
    @InjectRepository(ActionItem)
    private readonly actionItemRepository: Repository<ActionItem>,
    private readonly shiftSummaryClient: ShiftSummaryClient,
    private readonly incidentCreationService: IncidentCreationService,
    @Inject(forwardRef(() => VisitService))
    private readonly visitService: VisitService,
  ) {}

  async getHealth() {
    const data = await this.shiftSummaryClient.health();
    return successResponse(data, 'AI service health');
  }

  async getStats(orgId: string) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [
      generatedToday,
      accepted,
      edited,
      rejected,
      unresolved,
      queueSize,
      openIncidents,
      criticalIncidents,
      incidentsReviewedToday,
    ] = await Promise.all([
      this.eventRepository
        .createQueryBuilder('event')
        .where('event.org_id = :orgId', { orgId })
        .andWhere('event.event_type = :type', {
          type: AiSuggestionEventType.GENERATED,
        })
        .andWhere('event.created_at >= :startOfDay', { startOfDay })
        .getCount(),
      this.suggestionRepository.count({
        where: {
          orgId,
          status: AiSuggestionStatus.ACCEPTED,
        },
      }),
      this.suggestionRepository.count({
        where: {
          orgId,
          status: AiSuggestionStatus.EDITED_ACCEPTED,
        },
      }),
      this.suggestionRepository.count({
        where: { orgId, status: AiSuggestionStatus.REJECTED },
      }),
      this.suggestionRepository.count({
        where: { orgId, status: AiSuggestionStatus.UNRESOLVED },
      }),
      this.suggestionRepository.count({
        where: {
          orgId,
          status: In([
            AiSuggestionStatus.AWAITING_REVIEW,
            AiSuggestionStatus.UNRESOLVED,
            AiSuggestionStatus.IN_REVIEW,
          ]),
        },
      }),
      this.suggestionRepository.count({
        where: {
          orgId,
          suggestionType: AiSuggestionType.INCIDENT_DETECTION,
          status: In(OPEN_INCIDENT_STATUSES),
        },
      }),
      this.suggestionRepository
        .createQueryBuilder('suggestion')
        .where('suggestion.org_id = :orgId', { orgId })
        .andWhere('suggestion.suggestion_type = :suggestionType', {
          suggestionType: AiSuggestionType.INCIDENT_DETECTION,
        })
        .andWhere('suggestion.status IN (:...openStatuses)', {
          openStatuses: OPEN_INCIDENT_STATUSES,
        })
        .andWhere(
          "suggestion.fields->>'incidentSeverity' IN (:...severities)",
          {
            severities: ['CRITICAL', 'HIGH'],
          },
        )
        .getCount(),
      this.suggestionRepository
        .createQueryBuilder('suggestion')
        .where('suggestion.org_id = :orgId', { orgId })
        .andWhere('suggestion.suggestion_type = :suggestionType', {
          suggestionType: AiSuggestionType.INCIDENT_DETECTION,
        })
        .andWhere('suggestion.status = :status', {
          status: AiSuggestionStatus.REVIEWED,
        })
        .andWhere('suggestion.reviewed_at >= :startOfDay', { startOfDay })
        .getCount(),
    ]);

    return successResponse(
      {
        generatedToday,
        accepted,
        edited,
        rejected,
        unresolved,
        queueSize,
        openIncidents,
        criticalIncidents,
        incidentsReviewedToday,
      },
      'AI assist stats',
    );
  }

  async findActivity(orgId: string, dto: ListAiActivityDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const skip = (page - 1) * limit;

    const [events, total] = await this.eventRepository.findAndCount({
      where: { orgId },
      relations: ['actorUser', 'suggestion'],
      order: { createdAt: 'DESC' },
      skip,
      take: limit,
    });

    return successResponse(
      {
        items: events.map(toActivityItemDto),
        total,
        page,
        limit,
      },
      'AI assist activity',
    );
  }

  async findQueue(orgId: string, dto: ListAiQueueDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const skip = (page - 1) * limit;
    const sortColumn =
      dto.sortBy === 'createdAt'
        ? 'suggestion.createdAt'
        : 'suggestion.createdAt';
    const sortOrder = dto.sortOrder === 'ASC' ? 'ASC' : 'DESC';

    const qb = this.suggestionRepository
      .createQueryBuilder('suggestion')
      .innerJoinAndSelect('suggestion.visit', 'visit')
      .leftJoinAndSelect('visit.patient', 'patient')
      .leftJoinAndSelect('visit.dsp', 'dsp')
      .where('suggestion.org_id = :orgId', { orgId });

    if (dto.status) {
      qb.andWhere('suggestion.status = :status', { status: dto.status });
    } else {
      qb.andWhere('suggestion.status IN (:...activeStatuses)', {
        activeStatuses: ACTIVE_QUEUE_STATUSES,
      });
    }
    if (dto.confidence) {
      qb.andWhere('suggestion.confidence = :confidence', {
        confidence: dto.confidence,
      });
    }
    if (dto.dspId) {
      qb.andWhere('visit.caregiver_id = :dspId', { dspId: dto.dspId });
    }
    if (dto.suggestionType) {
      qb.andWhere('suggestion.suggestion_type = :suggestionType', {
        suggestionType: dto.suggestionType,
      });
    } else {
      qb.andWhere('suggestion.suggestion_type != :incidentType', {
        incidentType: AiSuggestionType.INCIDENT_DETECTION,
      });
    }
    if (dto.severity) {
      qb.andWhere("suggestion.fields->>'incidentSeverity' = :severity", {
        severity: dto.severity,
      });
    }
    if (dto.search?.trim()) {
      const search = `%${dto.search.trim()}%`;
      qb.andWhere(
        '(CAST(visit.id AS TEXT) ILIKE :search OR patient.first_name ILIKE :search OR patient.last_name ILIKE :search)',
        { search },
      );
    }

    const [rows, total] = await qb
      .orderBy(sortColumn, sortOrder)
      .skip(skip)
      .take(limit)
      .getManyAndCount();

    const items = rows.map((row) => {
      const client = row.visit?.patient;
      const dsp = row.visit?.dsp;
      const clientName = client
        ? `${client.firstName ?? ''} ${client.lastName ?? ''}`.trim()
        : 'Unknown Client';
      const dspName = dsp
        ? `${dsp.firstName ?? ''} ${dsp.lastName ?? ''}`.trim()
        : 'Unknown DSP';
      return toQueueItemDto(
        row,
        clientName,
        dspName,
        row.visit?.clientId ?? client?.id ?? '',
        row.visit?.dspId ?? dsp?.id ?? null,
      );
    });

    return successResponse({ items, total, page, limit }, 'AI review queue');
  }

  async findOneDetail(id: string, orgId: string) {
    const suggestion = await this.suggestionRepository.findOne({
      where: { id, orgId },
      relations: ['visit', 'visit.patient', 'visit.dsp', 'shiftCarePlanItem'],
    });
    if (!suggestion) {
      throw new NotFoundException('AI suggestion not found');
    }

    const visit = suggestion.visit;
    const client = visit?.patient;
    const dsp = visit?.dsp;
    const clientName = client
      ? `${client.firstName ?? ''} ${client.lastName ?? ''}`.trim()
      : 'Unknown Client';
    const dspName = dsp
      ? `${dsp.firstName ?? ''} ${dsp.lastName ?? ''}`.trim()
      : 'Unknown DSP';

    let carePlanVersion: string | null = null;
    if (suggestion.shiftCarePlanItem?.snapshotId) {
      const snapshot = await this.snapshotRepository.findOne({
        where: { id: suggestion.shiftCarePlanItem.snapshotId },
      });
      carePlanVersion = snapshot?.sourceCarePlanVersion
        ? `v${snapshot.sourceCarePlanVersion}`
        : null;
    }

    const evidenceRows = await this.shiftEvidenceRepository.find({
      where: { shiftId: suggestion.visitId },
      relations: ['createdByUser'],
      order: { createdAt: 'DESC' },
    });

    const evidenceSources = evidenceRows.map((evidence) => {
      const creator = evidence.createdByUser;
      const createdByName = creator
        ? `${creator.firstName ?? ''} ${creator.lastName ?? ''}`.trim()
        : 'Unknown';
      return toEvidenceSourceDto(evidence, createdByName);
    });

    let reviewedByName: string | null = null;
    if (suggestion.reviewedByUserId) {
      const reviewer = await this.userRepository.findOne({
        where: { id: suggestion.reviewedByUserId },
      });
      if (reviewer) {
        reviewedByName =
          `${reviewer.firstName ?? ''} ${reviewer.lastName ?? ''}`.trim() ||
          reviewer.email;
      }
    }

    return successResponse(
      toSuggestionDetailDto({
        suggestion,
        clientName,
        dspName,
        clientId: visit?.clientId ?? client?.id ?? '',
        dspId: visit?.dspId ?? dsp?.id ?? null,
        shiftDate: visit?.startedAt
          ? visit.startedAt.toISOString().slice(0, 10)
          : null,
        carePlanVersion,
        shiftDocumentationStatus: documentationStatusLabel(
          visit?.documentationStatus,
        ),
        evidenceSources,
        reviewedByName,
        visitNotes: visit?.notes ?? null,
      }),
      'AI suggestion detail',
    );
  }

  async generateForShift(visitId: string, orgId: string, userId?: string) {
    const visit = await this.visitRepository.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found');
    }

    if (
      visit.status !== SHIFT_STATUS.COMPLETED &&
      visit.status !== SHIFT_STATUS.IN_REVIEW
    ) {
      throw new BadRequestException(
        'AI suggestions can only be generated for completed or in-review shifts',
      );
    }

    const existing = await this.findVisitLevelSummarySuggestion(visitId, orgId);
    if (existing) {
      await this.generateIncidentSuggestion(visit, orgId, userId);
      return successResponse(
        { created: 0, suggestions: [existing.id] },
        'AI suggestions already exist for this shift',
      );
    }

    const { data, requestId } =
      await this.shiftSummaryClient.generateAiAssistShiftSummary(visitId, {
        orgId,
        userId,
      });

    const suggestion = this.suggestionRepository.create({
      orgId,
      visitId,
      shiftCarePlanItemId: null,
      suggestionType: AiSuggestionType.SHIFT_SUMMARY,
      status: AiSuggestionStatus.AWAITING_REVIEW,
      confidence: null,
      itemTypeLabel: 'Shift Summary',
      suggestionText: data.summary,
      fastapiResponse: data as unknown as Record<string, unknown>,
      fields: data.fields ?? null,
      usage: (data.usage as Record<string, unknown>) ?? null,
      carePlanCoverage: null,
      externalRequestId: requestId,
    });

    let saved: AiSuggestion;
    try {
      saved = await this.suggestionRepository.save(suggestion);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const concurrent = await this.findVisitLevelSummarySuggestion(
        visitId,
        orgId,
      );
      if (!concurrent) throw error;
      return successResponse(
        { created: 0, suggestions: [concurrent.id] },
        'AI suggestions already exist for this shift',
      );
    }

    await this.eventRepository.save(
      this.eventRepository.create({
        orgId,
        suggestionId: saved.id,
        visitId,
        eventType: AiSuggestionEventType.GENERATED,
        actorUserId: userId ?? null,
        message: 'AI shift summary generated',
        metadata: { itemTypeLabel: saved.itemTypeLabel },
      }),
    );

    await this.generateIncidentSuggestion(visit, orgId, userId);

    return successResponse(
      {
        created: 1,
        suggestions: [saved.id],
      },
      'AI suggestions generated',
    );
  }

  private findVisitLevelSummarySuggestion(visitId: string, orgId: string) {
    return this.suggestionRepository.findOne({
      where: {
        orgId,
        visitId,
        suggestionType: AiSuggestionType.SHIFT_SUMMARY,
        shiftCarePlanItemId: IsNull(),
      },
      order: { createdAt: 'DESC' },
    });
  }

  private async generateIncidentSuggestion(
    visit: Visit,
    orgId: string,
    userId?: string,
  ): Promise<void> {
    try {
      const { data } = await this.shiftSummaryClient.detectIncident(visit.id, {
        orgId,
        userId,
      });
      if (!data.incident_detected) return;

      const payload: IncidentPayload = {
        severity: data.incident_severity as IncidentPayload['severity'],
        confidence: data.confidence,
        incidentTypes: data.incident_type,
        incidentSummary: data.incident_summary,
        recommendedAdminReview: data.recommended_admin_review,
        suggestedNextStep: data.suggested_next_step,
      };
      await this.visitRepository.update(visit.id, {
        aiIncidentDetected: true,
        aiIncidentPayload: { ...payload },
      });
      visit.aiIncidentDetected = true;
      visit.aiIncidentPayload = { ...payload };
      await this.incidentCreationService.raiseIncidentIfNeeded({
        visit,
        orgId,
        actorUserId: userId ?? '',
        dspConfirmed: false,
      });
    } catch (error) {
      this.logger.warn(
        `Background incident generation failed for visit ${visit.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async batchGenerate(visitIds: string[], orgId: string, userId?: string) {
    if (visitIds.length > 50) {
      throw new BadRequestException('Maximum 50 shifts per batch request');
    }

    const results: Array<{ visitId: string; created: number; error?: string }> =
      [];
    for (const visitId of visitIds) {
      try {
        const result = await this.generateForShift(visitId, orgId, userId);
        const payload = result.data as { created?: number };
        results.push({ visitId, created: payload.created ?? 0 });
      } catch (error) {
        results.push({
          visitId,
          created: 0,
          error: error instanceof Error ? error.message : 'Generation failed',
        });
      }
    }

    return successResponse({ results }, 'Batch AI generation complete');
  }

  private async getSuggestionOrThrow(id: string, orgId: string) {
    const suggestion = await this.suggestionRepository.findOne({
      where: { id, orgId },
    });
    if (!suggestion) {
      throw new NotFoundException('AI suggestion not found');
    }
    return suggestion;
  }

  private async getIncidentOrThrow(id: string, orgId: string) {
    const suggestion = await this.getSuggestionOrThrow(id, orgId);
    if (suggestion.suggestionType !== AiSuggestionType.INCIDENT_DETECTION) {
      throw new BadRequestException('Suggestion is not an incident detection');
    }
    return suggestion;
  }

  private async syncActionItemForIncident(
    suggestion: AiSuggestion,
    status: ActionItemStatus,
  ) {
    const taskKey = `AI_INCIDENT_REVIEW:${suggestion.visitId}`;
    const actionItem = await this.actionItemRepository.findOne({
      where: { orgId: suggestion.orgId, taskKey },
    });
    if (!actionItem) return;
    actionItem.status = status;
    await this.actionItemRepository.save(actionItem);
  }

  private assertSuggestionReviewable(suggestion: AiSuggestion) {
    if (!REVIEWABLE_STATUSES.includes(suggestion.status)) {
      throw new BadRequestException(
        `Suggestion is already in terminal status: ${suggestion.status}`,
      );
    }
  }

  private async recordEvent(params: {
    orgId: string;
    suggestionId: string;
    visitId: string;
    eventType: AiSuggestionEventType;
    actorUserId?: string;
    message: string;
    metadata?: Record<string, unknown>;
  }) {
    await this.eventRepository.save(this.eventRepository.create(params));
  }

  private async updateAiFlags(
    suggestion: AiSuggestion,
    flags: Record<string, unknown>,
  ) {
    const items = await this.resolveAiFlagTargets(suggestion);
    if (items.length === 0) return;
    for (const item of items) {
      item.aiFlags = {
        ...(item.aiFlags ?? {}),
        ...flags,
      };
    }
    await this.shiftCarePlanItemRepository.save(items);
  }

  /**
   * Visit-level align suggestions carry no item FK, so the review outcome is
   * stamped onto every care plan item the AI reported as uncovered.
   */
  private async resolveAiFlagTargets(
    suggestion: AiSuggestion,
  ): Promise<ShiftCarePlanItem[]> {
    if (suggestion.shiftCarePlanItemId) {
      const item = await this.shiftCarePlanItemRepository.findOne({
        where: { id: suggestion.shiftCarePlanItemId },
      });
      return item ? [item] : [];
    }

    const uncovered = new Set(
      Object.entries(suggestion.carePlanCoverage ?? {})
        .filter(([, covered]) => covered === false)
        .map(([label]) => label.trim().toLowerCase()),
    );
    if (uncovered.size === 0) return [];

    const items = await this.shiftCarePlanItemRepository.find({
      where: { visitId: suggestion.visitId },
    });
    return items.filter((item) =>
      uncovered.has(item.label.trim().toLowerCase()),
    );
  }

  private async applyNotesToVisit(visitId: string, text: string) {
    await this.visitRepository.update(visitId, { notes: text });
  }

  private async allSuggestionsResolved(visitId: string): Promise<boolean> {
    const nonTerminal = await this.suggestionRepository.count({
      where: {
        visitId,
        status: Not(In(TERMINAL_STATUSES)),
      },
    });
    return nonTerminal === 0;
  }

  private async hasEscalatedSuggestions(visitId: string): Promise<boolean> {
    const escalated = await this.suggestionRepository.count({
      where: {
        visitId,
        escalatedAt: Not(null as unknown as Date),
      },
    });
    return escalated > 0;
  }

  private async tryFinalizeVisitAfterReview(
    visitId: string,
    _orgId: string,
    _actorUserId: string,
  ) {
    const allResolved = await this.allSuggestionsResolved(visitId);
    if (!allResolved) return;

    const hasEscalated = await this.hasEscalatedSuggestions(visitId);
    if (hasEscalated) return;

    this.logger.log(
      `AI review completed for visit ${visitId}; billing classification is required before approval.`,
    );
  }

  async acceptSuggestion(id: string, orgId: string, userId: string) {
    const suggestion = await this.getSuggestionOrThrow(id, orgId);
    this.assertSuggestionReviewable(suggestion);

    suggestion.status = AiSuggestionStatus.ACCEPTED;
    suggestion.reviewedByUserId = userId;
    suggestion.reviewedAt = new Date();
    await this.suggestionRepository.save(suggestion);

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.ACCEPTED,
      actorUserId: userId,
      message: 'AI suggestion accepted as-is',
    });

    await this.updateAiFlags(suggestion, {
      aiSuggested: true,
      suggestionId: id,
      acceptedAsIs: true,
      editedThenAccepted: false,
      reviewedAt: suggestion.reviewedAt.toISOString(),
      reviewedByUserId: userId,
    });

    await this.applyNotesToVisit(suggestion.visitId, suggestion.suggestionText);
    await this.tryFinalizeVisitAfterReview(suggestion.visitId, orgId, userId);

    return successResponse(suggestion, 'Suggestion accepted');
  }

  async editAcceptSuggestion(
    id: string,
    orgId: string,
    userId: string,
    editedText: string,
  ) {
    const suggestion = await this.getSuggestionOrThrow(id, orgId);
    this.assertSuggestionReviewable(suggestion);

    suggestion.status = AiSuggestionStatus.EDITED_ACCEPTED;
    suggestion.editedText = editedText;
    suggestion.reviewedByUserId = userId;
    suggestion.reviewedAt = new Date();
    await this.suggestionRepository.save(suggestion);

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.EDITED,
      actorUserId: userId,
      message: 'AI suggestion edited then accepted',
      metadata: { editedText },
    });

    await this.updateAiFlags(suggestion, {
      aiSuggested: true,
      suggestionId: id,
      acceptedAsIs: false,
      editedThenAccepted: true,
      editedText,
      reviewedAt: suggestion.reviewedAt.toISOString(),
      reviewedByUserId: userId,
    });

    await this.applyNotesToVisit(suggestion.visitId, editedText);
    await this.tryFinalizeVisitAfterReview(suggestion.visitId, orgId, userId);

    return successResponse(suggestion, 'Suggestion edited and accepted');
  }

  async rejectSuggestion(
    id: string,
    orgId: string,
    userId: string,
    reason?: string,
  ) {
    const suggestion = await this.getSuggestionOrThrow(id, orgId);
    this.assertSuggestionReviewable(suggestion);

    suggestion.status = AiSuggestionStatus.REJECTED;
    suggestion.rejectReason = reason ?? null;
    suggestion.reviewedByUserId = userId;
    suggestion.reviewedAt = new Date();
    await this.suggestionRepository.save(suggestion);

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.REJECTED,
      actorUserId: userId,
      message: reason
        ? `AI suggestion rejected: ${reason}`
        : 'AI suggestion rejected',
      metadata: reason ? { reason } : undefined,
    });

    await this.tryFinalizeVisitAfterReview(suggestion.visitId, orgId, userId);

    return successResponse(suggestion, 'Suggestion rejected');
  }

  async acknowledgeIncident(id: string, orgId: string, userId: string) {
    const suggestion = await this.getIncidentOrThrow(id, orgId);
    if (suggestion.status !== AiSuggestionStatus.AWAITING_REVIEW) {
      throw new BadRequestException(
        `Incident cannot be acknowledged from status: ${suggestion.status}`,
      );
    }

    suggestion.status = AiSuggestionStatus.IN_REVIEW;
    await this.suggestionRepository.save(suggestion);

    await this.syncActionItemForIncident(
      suggestion,
      ActionItemStatus.ACKNOWLEDGED,
    );

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.INCIDENT_ACKNOWLEDGED,
      actorUserId: userId,
      message: 'AI incident acknowledged',
    });

    return successResponse(suggestion, 'Incident acknowledged');
  }

  async reviewIncident(id: string, orgId: string, userId: string) {
    const suggestion = await this.getIncidentOrThrow(id, orgId);
    if (!INCIDENT_REVIEWABLE_STATUSES.includes(suggestion.status)) {
      throw new BadRequestException(
        `Incident cannot be reviewed from status: ${suggestion.status}`,
      );
    }

    suggestion.status = AiSuggestionStatus.REVIEWED;
    suggestion.reviewedByUserId = userId;
    suggestion.reviewedAt = new Date();
    await this.suggestionRepository.save(suggestion);

    await this.syncActionItemForIncident(
      suggestion,
      ActionItemStatus.COMPLETED,
    );

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.INCIDENT_REVIEWED,
      actorUserId: userId,
      message: 'AI incident marked as reviewed',
    });

    return successResponse(suggestion, 'Incident reviewed');
  }

  async dismissIncident(
    id: string,
    orgId: string,
    userId: string,
    reason: string,
  ) {
    const suggestion = await this.getIncidentOrThrow(id, orgId);
    if (!INCIDENT_REVIEWABLE_STATUSES.includes(suggestion.status)) {
      throw new BadRequestException(
        `Incident cannot be dismissed from status: ${suggestion.status}`,
      );
    }

    suggestion.status = AiSuggestionStatus.DISMISSED;
    suggestion.rejectReason = reason;
    suggestion.reviewedByUserId = userId;
    suggestion.reviewedAt = new Date();
    await this.suggestionRepository.save(suggestion);

    await this.syncActionItemForIncident(
      suggestion,
      ActionItemStatus.COMPLETED,
    );

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.INCIDENT_DISMISSED,
      actorUserId: userId,
      message: `AI incident dismissed: ${reason}`,
      metadata: { reason },
    });

    return successResponse(suggestion, 'Incident dismissed');
  }

  async escalateSuggestion(id: string, orgId: string, userId: string) {
    const suggestion = await this.getSuggestionOrThrow(id, orgId);
    this.assertSuggestionReviewable(suggestion);

    suggestion.status = AiSuggestionStatus.IN_REVIEW;
    suggestion.escalatedAt = new Date();
    await this.suggestionRepository.save(suggestion);

    await this.visitRepository.update(suggestion.visitId, {
      aiReviewEscalatedAt: new Date(),
    });

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.ESCALATED,
      actorUserId: userId,
      message: 'AI suggestion escalated for review',
    });

    return successResponse(suggestion, 'Suggestion escalated');
  }

  async assignSuggestion(
    id: string,
    orgId: string,
    userId: string,
    assigneeUserId: string,
  ) {
    const suggestion = await this.getSuggestionOrThrow(id, orgId);
    const assignee = await this.userRepository.findOne({
      where: { id: assigneeUserId },
      relations: ['role'],
    });
    if (!assignee) {
      throw new NotFoundException('Assignee user not found');
    }

    const assigneeRole = assignee.role as Role | undefined;
    if (assigneeRole?.slug === Roles.DSP) {
      throw new BadRequestException(
        'DSP users cannot be assigned AI suggestion reviews',
      );
    }

    suggestion.assignedToUserId = assigneeUserId;
    suggestion.status = AiSuggestionStatus.IN_REVIEW;
    await this.suggestionRepository.save(suggestion);

    await this.recordEvent({
      orgId,
      suggestionId: id,
      visitId: suggestion.visitId,
      eventType: AiSuggestionEventType.ASSIGNED,
      actorUserId: userId,
      message:
        `AI suggestion assigned to ${assignee.firstName ?? ''} ${assignee.lastName ?? ''}`.trim(),
      metadata: { assigneeUserId },
    });

    const taskKey = `AI_SUGGESTION_REVIEW:${suggestion.id}`;
    const existingTask = await this.actionItemRepository.findOne({
      where: { orgId, taskKey },
    });

    if (existingTask) {
      existingTask.assignedToId = assigneeUserId;
      existingTask.title = `AI suggestion review — ${suggestion.itemTypeLabel ?? 'Shift Summary'}`;
      existingTask.status = ActionItemStatus.OPEN;
      existingTask.context = {
        ...(existingTask.context ?? {}),
        suggestionId: suggestion.id,
        visitId: suggestion.visitId,
        actionType: 'AI_SUGGESTION_REVIEW',
      };
      await this.actionItemRepository.save(existingTask);
    } else {
      const visit = await this.visitRepository.findOne({
        where: { id: suggestion.visitId },
      });
      await this.actionItemRepository.save(
        this.actionItemRepository.create({
          orgId,
          type: ActionItemType.TASK,
          taskKey,
          taskSource: TaskSource.AI_ASSIST,
          title: `AI suggestion review — ${suggestion.itemTypeLabel ?? 'Shift Summary'}`,
          details: `Review AI suggestion for shift ${suggestion.visitId}`,
          status: ActionItemStatus.OPEN,
          assignedToId: assigneeUserId,
          visitId: suggestion.visitId,
          clientId: visit?.clientId ?? null,
          dspId: visit?.dspId ?? null,
          shiftId: suggestion.visitId,
          context: {
            actionType: 'AI_SUGGESTION_REVIEW',
            suggestionId: suggestion.id,
            visitId: suggestion.visitId,
          },
        }),
      );
    }

    return successResponse(suggestion, 'Suggestion assigned');
  }

  async getAssignees(orgId: string) {
    const dspRole = await this.roleRepository.findOne({
      where: { slug: Roles.DSP },
    });

    const qb = this.userRepository
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.role', 'role')
      .innerJoin('user.userOrgs', 'orgUser', 'orgUser.org_id = :orgId', {
        orgId,
      })
      .where('user.deleted_at IS NULL');

    if (dspRole) {
      qb.andWhere('user.role_id != :dspRoleId', { dspRoleId: dspRole.id });
    }

    const users = await qb
      .orderBy('user.firstName', 'ASC')
      .addOrderBy('user.lastName', 'ASC')
      .getMany();

    return successResponse(
      users.map((u) => ({
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        role: u.role?.name ?? u.role?.slug ?? '',
      })),
      'Assignable users',
    );
  }
}
