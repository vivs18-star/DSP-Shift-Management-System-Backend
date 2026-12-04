import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ActionItem,
  ActionItemStatus,
  ActionItemType,
  AlertType,
  TaskSource,
} from '@modules/action-item/entities/action-item.entity';
import {
  mapSeverityToActionPriority,
  type IncidentPayload,
} from '@modules/visit/visit-ai-incident.util';
import { Visit } from '@modules/visit/entities/visit.entity';
import {
  AiSuggestion,
  AiSuggestionConfidence,
  AiSuggestionStatus,
  AiSuggestionType,
} from './entities/ai-suggestion.entity';
import {
  AiSuggestionEvent,
  AiSuggestionEventType,
} from './entities/ai-suggestion-event.entity';

export function mapConfidenceFromNumeric(
  confidence: number,
): AiSuggestionConfidence {
  if (confidence >= 0.8) return AiSuggestionConfidence.HIGH;
  if (confidence >= 0.5) return AiSuggestionConfidence.MEDIUM;
  return AiSuggestionConfidence.LOW;
}

@Injectable()
export class IncidentCreationService {
  constructor(
    @InjectRepository(AiSuggestion)
    private readonly suggestionRepository: Repository<AiSuggestion>,
    @InjectRepository(AiSuggestionEvent)
    private readonly eventRepository: Repository<AiSuggestionEvent>,
    @InjectRepository(ActionItem)
    private readonly actionItemRepository: Repository<ActionItem>,
  ) {}

  async raiseIncidentIfNeeded({
    visit,
    orgId,
    actorUserId,
    dspConfirmed = true,
  }: {
    visit: Visit;
    orgId: string;
    actorUserId: string;
    dspConfirmed?: boolean;
  }): Promise<void> {
    if (!visit.aiIncidentDetected || !visit.aiIncidentPayload) return;

    const payload = visit.aiIncidentPayload as unknown as IncidentPayload;
    if (!payload.recommendedAdminReview) return;

    const existing = await this.suggestionRepository.findOne({
      where: {
        orgId,
        visitId: visit.id,
        suggestionType: AiSuggestionType.INCIDENT_DETECTION,
      },
    });
    if (existing) return;

    const suggestion = await this.suggestionRepository.save(
      this.suggestionRepository.create({
        orgId,
        visitId: visit.id,
        shiftCarePlanItemId: null,
        suggestionType: AiSuggestionType.INCIDENT_DETECTION,
        status: AiSuggestionStatus.AWAITING_REVIEW,
        confidence: mapConfidenceFromNumeric(payload.confidence),
        itemTypeLabel: payload.incidentTypes[0] ?? 'Incident',
        suggestionText: payload.incidentSummary,
        fields: {
          incidentSeverity: payload.severity,
          incidentTypes: payload.incidentTypes,
          suggestedNextStep: payload.suggestedNextStep,
          dspConfirmed,
        },
        fastapiResponse: visit.aiIncidentPayload,
      }),
    );

    await this.eventRepository.save(
      this.eventRepository.create({
        orgId,
        suggestionId: suggestion.id,
        visitId: visit.id,
        eventType: AiSuggestionEventType.INCIDENT_RAISED,
        actorUserId: actorUserId || null,
        message: `AI incident detected: ${payload.severity}`,
        metadata: { severity: payload.severity },
      }),
    );

    const taskKey = `AI_INCIDENT_REVIEW:${visit.id}`;
    const existingAlert = await this.actionItemRepository.findOne({
      where: [
        { orgId, taskKey },
        {
          orgId,
          visitId: visit.id,
          alertType: AlertType.AI_INCIDENT_DETECTED,
        },
      ],
    });
    if (existingAlert) return;

    try {
      await this.actionItemRepository.save(
        this.actionItemRepository.create({
          orgId,
          type: ActionItemType.ALERT,
          alertType: AlertType.AI_INCIDENT_DETECTED,
          taskKey,
          taskSource: TaskSource.AI_ASSIST,
          priority: mapSeverityToActionPriority(payload.severity) as never,
          title: `AI Incident — ${payload.severity}`,
          details: payload.incidentSummary,
          status: ActionItemStatus.PENDING,
          visitId: visit.id,
          clientId: visit.clientId,
          dspId: visit.dspId,
          shiftId: visit.id,
          context: {
            actionType: 'AI_INCIDENT_REVIEW',
            suggestionId: suggestion.id,
            visitId: visit.id,
          },
        }),
      );
    } catch (error) {
      const record = error as {
        code?: string;
        driverError?: { code?: string };
      };
      if (record.code === '23505' || record.driverError?.code === '23505') {
        return;
      }
      throw error;
    }
  }
}
