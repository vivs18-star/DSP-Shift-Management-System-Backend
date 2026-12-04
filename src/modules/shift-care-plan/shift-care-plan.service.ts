import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import { ShiftCarePlanSnapshot } from './entities/shift-care-plan-snapshot.entity';
import {
  ShiftCarePlanItem,
  ShiftCarePlanItemStatus,
} from './entities/shift-care-plan-item.entity';
import {
  DocumentationStatus,
  Visit,
} from '@modules/visit/entities/visit.entity';
import { BulkUpsertSnapshotDto } from './dto/bulk-upsert-snapshot.dto';
import { ShiftNoteGenerateMode } from './dto/generate-shift-note.dto';
import { UpdateShiftCarePlanItemDto } from './dto/update-shift-care-plan-item.dto';
import { AuthTokenPayload } from '@common/types';
import { Roles, SHIFT_STATUS } from '@common/constants';
import {
  ShiftAutofillCandidateResponseDto,
  ShiftAutofillIneligibleReason,
  ShiftAutofillItemPrefillDto,
  ShiftAutofillVisitPrefillDto,
} from './dto/autofill-candidate.dto';
import {
  shiftCarePlanItemDefinitionsMatch,
  sortItemsByDefinitionSignature,
} from './shift-care-plan-match.util';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { CarePlanFrequencyKind } from '@modules/patient/entities/patient.entity';
import {
  normalizeCarePlanTiming,
  validateCarePlanTiming,
} from '@modules/patient/care-plan-timing.util';
import { extractAlignSuggestionForItem } from './care-plan-align.util';
import {
  ShiftCarePlanItemAudit,
  ShiftCarePlanItemAuditAction,
} from './entities/shift-care-plan-item-audit.entity';
import {
  mapAuditActionLabel,
  resolveAuditActionFromItemUpdate,
} from './shift-care-plan-audit.util';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityLifecycleEvent } from '@common/events/entity-lifecycle.event';
import { ShiftSummaryClient } from '@modules/ai-assist/shift-summary.client';
import { IncidentKeywordScanService } from '@modules/incident-keyword/incident-keyword-scan.service';
import { ShiftMedicalProfessionalVisitService } from '@modules/shift-medical-professional-visit/shift-medical-professional-visit.service';
import {
  SystemConfig,
  SystemConfigCategory,
} from '@modules/system-config/entities/system-config.entity';
import {
  carePlanLinkLabelKey,
  hiddenLinkedItemLabels,
} from '@modules/system-config/care-plan-option-linkage.util';
import {
  categoriesMissingSectionSummary,
  isOneSummaryCategory,
  mergeSectionSummaries,
  oneSummaryCategoryKeysFromConfigs,
} from './shift-care-plan-section-summary.util';

const DEFAULT_HISTORY_DAYS = 7;

/** A prior shift may seed autofill once submitted, whether or not it is approved. */
const AUTOFILL_SOURCE_STATUSES = [
  SHIFT_STATUS.COMPLETED,
  SHIFT_STATUS.IN_REVIEW,
  SHIFT_STATUS.APPROVED,
];

/** Shifts that represent no delivered care and must not suppress a due task. */
const NON_CARE_VISIT_STATUSES = [
  SHIFT_STATUS.DRAFT,
  SHIFT_STATUS.CANCELLED,
  SHIFT_STATUS.SCHEDULED,
  SHIFT_STATUS.PENDING_CLOCKIN,
];

/** Item status is string (custom category keys); compare to built-in enum values safely. */
const isBuiltinStatus = (
  status: string | null | undefined,
  expected: ShiftCarePlanItemStatus,
): boolean => status === (expected as string);

/**
 * "Checked" for "If checked, show" linkage: any status other than Pending or
 * Skipped (Completed or a custom completion status).
 */
const isCheckedStatus = (status: string | null | undefined): boolean =>
  !!status &&
  !isBuiltinStatus(status, ShiftCarePlanItemStatus.PENDING) &&
  !isBuiltinStatus(status, ShiftCarePlanItemStatus.SKIPPED);

@Injectable()
export class ShiftCarePlanService {
  private readonly logger = new Logger(ShiftCarePlanService.name);

  constructor(
    @InjectRepository(ShiftCarePlanSnapshot)
    private readonly snapshotRepo: Repository<ShiftCarePlanSnapshot>,
    @InjectRepository(ShiftCarePlanItem)
    private readonly itemRepo: Repository<ShiftCarePlanItem>,
    @InjectRepository(ShiftCarePlanItemAudit)
    private readonly auditRepo: Repository<ShiftCarePlanItemAudit>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly actionItemService: ActionItemService,
    private readonly eventEmitter: EventEmitter2,
    private readonly shiftSummaryClient: ShiftSummaryClient,
    private readonly incidentKeywordScanService: IncidentKeywordScanService,
    private readonly medicalProfessionalVisitService: ShiftMedicalProfessionalVisitService,
  ) {}

  private autofillIneligible(
    visitId: string,
    reason: ShiftAutofillIneligibleReason,
  ): ShiftAutofillCandidateResponseDto {
    this.logger.debug(`Autofill ineligible for visit ${visitId}: ${reason}`);
    return { eligible: false, reason };
  }

  async countCarePlanItemsForVisit(visitId: string): Promise<number> {
    return this.itemRepo.count({
      where: { visitId, deletedAt: IsNull() },
    });
  }

  /**
   * Required checklist items that are still unchecked (PENDING). Rows that
   * share a care-plan label (e.g. N times per day) count as one item, which
   * is satisfied once any of its rows has been acted on.
   */
  findMissingRequiredItems(
    items: ShiftCarePlanItem[],
  ): Array<{ id: string; label: string }> {
    const groups = new Map<string, ShiftCarePlanItem[]>();
    for (const item of items) {
      if (!item.isRequired || item.deletedAt) continue;
      const key = item.sourceLabelKey || item.id;
      const group = groups.get(key) ?? [];
      group.push(item);
      groups.set(key, group);
    }
    const missing: Array<{ id: string; label: string }> = [];
    for (const group of groups.values()) {
      const allPending = group.every((item) =>
        isBuiltinStatus(item.status, ShiftCarePlanItemStatus.PENDING),
      );
      if (allPending) {
        missing.push({ id: group[0].id, label: group[0].label });
      }
    }
    return missing;
  }

  /**
   * Clock-out gate: every required checklist item must be checked. Throws a
   * 400 "Missing required: A, B" with the structured list for the client.
   */
  async assertRequiredItemsChecked(visitId: string): Promise<void> {
    const items = await this.itemRepo.find({
      where: { visitId, deletedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });
    const missing = this.findMissingRequiredItems(items);
    if (missing.length === 0) return;
    throw new BadRequestException({
      code: 'MISSING_REQUIRED_CARE_SUPPORTS',
      message: `Missing required: ${missing.map((item) => item.label).join(', ')}`,
      missingRequired: missing,
    });
  }

  /**
   * At clock-out, unchecked optional items are recorded as SKIPPED. Skipped
   * items need no comment or documentation.
   */
  async skipUncheckedOptionalItems(
    visitId: string,
    userId?: string | null,
  ): Promise<number> {
    const items = await this.itemRepo.find({
      where: { visitId, deletedAt: IsNull() },
    });
    const ids = items
      .filter(
        (item) =>
          !item.isRequired &&
          isBuiltinStatus(item.status, ShiftCarePlanItemStatus.PENDING),
      )
      .map((item) => item.id);
    if (ids.length === 0) return 0;
    const now = new Date();
    await this.itemRepo.update(
      { id: In(ids) },
      {
        status: ShiftCarePlanItemStatus.SKIPPED,
        completedAt: now,
        completedByUserId: userId ?? null,
        clientUpdatedAt: now,
      },
    );
    return ids.length;
  }

  async bulkUpsertSnapshot(
    dto: BulkUpsertSnapshotDto,
    user: AuthTokenPayload,
  ): Promise<{ snapshot: ShiftCarePlanSnapshot; items: ShiftCarePlanItem[] }> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.visitRepo.findOne({
      where: { id: dto.visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found for snapshot upsert.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Cannot upsert snapshot for another DSP.');
    }

    return this.dataSource.transaction(async (manager) => {
      const snapshotRepo = manager.getRepository(ShiftCarePlanSnapshot);
      const itemRepo = manager.getRepository(ShiftCarePlanItem);
      const visitRepo = manager.getRepository(Visit);

      let existingSnapshot = await snapshotRepo.findOne({
        where: { id: dto.id, deletedAt: IsNull() },
      });

      if (!existingSnapshot) {
        existingSnapshot = await snapshotRepo.findOne({
          where: { visitId: dto.visitId, deletedAt: IsNull() },
        });
      }

      if (existingSnapshot) {
        if (
          existingSnapshot.sourceCarePlanLabelsHash !==
          dto.sourceCarePlanLabelsHash
        ) {
          throw new BadRequestException(
            'Snapshot already exists with a different hash; snapshots are immutable.',
          );
        }
        dto.id = existingSnapshot.id;
        if (dto.sectionSummaries !== undefined) {
          const nextSummaries = this.resolveSectionSummaries(
            existingSnapshot.sectionSummaries,
            dto.sectionSummaries,
            existingSnapshot.oneSummaryCategories,
          );
          await snapshotRepo.update(
            { id: existingSnapshot.id },
            {
              sectionSummaries: nextSummaries as QueryDeepPartialEntity<
                Record<string, string>
              > | null,
            },
          );
          existingSnapshot.sectionSummaries = nextSummaries;
        }
      } else {
        // Copy the org's "One Summary for Entire Section" categories into the
        // snapshot so later settings changes do not alter this shift.
        const categoryConfigs = await manager
          .getRepository(SystemConfig)
          .find({
            where: {
              orgId,
              category: SystemConfigCategory.CARE_PLAN_CATEGORY,
            },
          });
        const oneSummaryCategories =
          oneSummaryCategoryKeysFromConfigs(categoryConfigs);
        const sectionSummaries =
          dto.sectionSummaries !== undefined
            ? this.resolveSectionSummaries(
                null,
                dto.sectionSummaries,
                oneSummaryCategories,
              )
            : null;
        existingSnapshot = {
          oneSummaryCategories:
            oneSummaryCategories.length > 0 ? oneSummaryCategories : null,
          sectionSummaries,
        } as ShiftCarePlanSnapshot;
        await snapshotRepo.insert({
          id: dto.id,
          visitId: dto.visitId,
          clientId: dto.clientId,
          sourceCarePlanLabelsHash: dto.sourceCarePlanLabelsHash,
          sourceCarePlanVersion: dto.sourceCarePlanVersion ?? null,
          oneSummaryCategories: existingSnapshot.oneSummaryCategories,
          sectionSummaries: sectionSummaries as QueryDeepPartialEntity<
            Record<string, string>
          > | null,
          createdByUserId: user.id!,
        });

        // Emit CARE_PLAN.ACTIVATED when a new snapshot is first created
        this.eventEmitter.emit(
          'entity.lifecycle',
          new EntityLifecycleEvent(orgId, 'CARE_PLAN', 'ACTIVATED', {
            snapshotId: dto.id,
            visitId: dto.visitId,
            clientId: dto.clientId,
            sourceCarePlanVersion: dto.sourceCarePlanVersion ?? null,
            createdByUserId: user.id,
          }),
        );
      }

      const auditRepo = manager.getRepository(ShiftCarePlanItemAudit);

      for (const itemDto of dto.items) {
        this.validateBulkItemPayload(
          itemDto,
          isOneSummaryCategory(
            existingSnapshot.oneSummaryCategories,
            itemDto.category,
          ),
        );

        let existing = await itemRepo.findOne({
          where: { id: itemDto.id, deletedAt: IsNull() },
        });

        // Phase 2: If no match by ID, find by (visitId, sourceLabelKey) to handle
        // cross-device ID drift — two devices may create items with different UUIDs
        // for the same care-plan label.
        if (!existing && itemDto.sourceLabelKey) {
          existing = await itemRepo.findOne({
            where: {
              visitId: itemDto.visitId,
              sourceLabelKey: itemDto.sourceLabelKey,
              deletedAt: IsNull(),
            },
          });
          if (existing) {
            // Rewrite the incoming ID to match the canonical server row
            itemDto.id = existing.id;
          }
        }

        const incomingClientTs = new Date(itemDto.clientUpdatedAt);
        if (
          existing &&
          incomingClientTs.getTime() <= existing.clientUpdatedAt.getTime()
        ) {
          continue;
        }

        const previousItem = existing ?? null;
        const nextComment =
          itemDto.comment !== undefined
            ? (itemDto.comment ?? '').trim() || null
            : (existing?.comment ?? null);
        const nextAiFlags =
          itemDto.aiFlags !== undefined
            ? itemDto.aiFlags
            : (existing?.aiFlags ?? null);

        const timing = normalizeCarePlanTiming(itemDto);

        await itemRepo.upsert(
          {
            id: itemDto.id,
            snapshotId: dto.id,
            visitId: itemDto.visitId,
            clientId: itemDto.clientId,
            sourceLabelKey: itemDto.sourceLabelKey,
            label: itemDto.label,
            frequencyKind: itemDto.frequencyKind,
            intervalHours: itemDto.intervalHours ?? null,
            timesPerDay: itemDto.timesPerDay ?? null,
            intervalDays: timing.intervalDays,
            dayOfWeek: timing.dayOfWeek,
            commentRequired: itemDto.commentRequired,
            timeRequired: itemDto.timeRequired ?? false,
            isRequired: itemDto.isRequired ?? false,
            commentHelpText: itemDto.commentHelpText?.trim() || null,
            timeHelpText: itemDto.timeHelpText?.trim() || null,
            category: itemDto.category ?? 'CHECKLIST',
            categoryColor: itemDto.categoryColor ?? null,
            status: itemDto.status,
            completedAt: itemDto.completedAt
              ? new Date(itemDto.completedAt)
              : null,
            completedByUserId: itemDto.completedByUserId ?? null,
            comment: nextComment,
            aiFlags: nextAiFlags as QueryDeepPartialEntity<
              Record<string, unknown>
            > | null,
            clientUpdatedAt: incomingClientTs,
          },
          ['id'],
        );

        if (previousItem) {
          const auditEntry = resolveAuditActionFromItemUpdate({
            previousItem,
            nextComment,
            nextAiFlags,
          });
          if (auditEntry) {
            await this.insertAuditEntry(auditRepo, {
              item: previousItem,
              orgId,
              actorUserId: itemDto.completedByUserId ?? user.id ?? null,
              actionStatus: auditEntry.action,
              aiSuggestedText: auditEntry.aiSuggestedText,
              finalSavedText: auditEntry.finalSavedText,
            });
          }
        }
      }

      const docStatus = await this.computeDocumentationStatusInTx(
        manager,
        dto.visitId,
      );
      await visitRepo.update(
        { id: dto.visitId },
        {
          documentationStatus: docStatus,
          documentationIncompleteAt:
            docStatus === DocumentationStatus.INCOMPLETE ? new Date() : null,
        },
      );

      const visitAfter = await visitRepo.findOne({
        where: { id: dto.visitId },
      });
      if (visitAfter?.endedAt && docStatus === DocumentationStatus.INCOMPLETE) {
        await this.actionItemService.createShiftDocumentationIncompleteAlerts(
          dto.visitId,
          manager,
        );
      }
      if (docStatus === DocumentationStatus.COMPLETE) {
        await this.actionItemService.resolveShiftDocumentationIncompleteAlerts(
          dto.visitId,
          manager,
        );
        await this.actionItemService.resolveIncompleteShiftEscalations(
          dto.visitId,
          manager,
        );
      }

      // Emit SHIFT_DOCUMENTATION business event
      if (docStatus === DocumentationStatus.INCOMPLETE) {
        this.eventEmitter.emit(
          'entity.lifecycle',
          new EntityLifecycleEvent(orgId, 'SHIFT_DOCUMENTATION', 'INCOMPLETE', {
            visitId: dto.visitId,
            clientId: dto.clientId,
            dspId: visit.dspId,
            documentationStatus: docStatus,
          }),
        );
      } else if (docStatus === DocumentationStatus.COMPLETE) {
        this.eventEmitter.emit(
          'entity.lifecycle',
          new EntityLifecycleEvent(orgId, 'SHIFT_DOCUMENTATION', 'COMPLETED', {
            visitId: dto.visitId,
            clientId: dto.clientId,
            dspId: visit.dspId,
            documentationStatus: docStatus,
          }),
        );
      }

      const snapshot = await snapshotRepo.findOneOrFail({
        where: { id: dto.id },
      });
      const items = await itemRepo.find({
        where: { visitId: dto.visitId, deletedAt: IsNull() },
        order: { createdAt: 'ASC' },
      });
      return { snapshot, items };
    });
  }

  async updateItem(
    itemId: string,
    dto: UpdateShiftCarePlanItemDto,
    user: AuthTokenPayload,
  ): Promise<ShiftCarePlanItem> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    interface KeywordScanCandidate {
      visitId: string;
      dspId: string | null;
      clientId: string | null;
      itemLabel: string;
      comment: string;
    }

    const { updatedItem, keywordScan } = await this.dataSource.transaction(
      async (
        manager,
      ): Promise<{
        updatedItem: ShiftCarePlanItem;
        keywordScan: KeywordScanCandidate | null;
      }> => {
        const itemRepo = manager.getRepository(ShiftCarePlanItem);
        const visitRepo = manager.getRepository(Visit);

        const item = await itemRepo.findOne({
          where: { id: itemId, deletedAt: IsNull() },
          relations: { visit: true },
        });
        if (!item) {
          throw new NotFoundException('Shift care plan item not found.');
        }
        if (item.visit.orgId !== orgId) {
          throw new ForbiddenException('Item not in your organization.');
        }
        if (user.role === Roles.DSP && item.visit.dspId !== user.id) {
          throw new ForbiddenException('Cannot update items for another DSP.');
        }

        const incomingClientTs = new Date(dto.clientUpdatedAt);
        if (incomingClientTs.getTime() <= item.clientUpdatedAt.getTime()) {
          return { updatedItem: item, keywordScan: null };
        }

        const nextStatus: string =
          dto.status ??
          (dto.checked === true
            ? ShiftCarePlanItemStatus.COMPLETED
            : dto.checked === false
              ? ShiftCarePlanItemStatus.PENDING
              : item.status);

        const comment = (dto.comment ?? item.comment ?? '').trim();
        const statusUnchanged = nextStatus === item.status;
        const commentUnchanged = comment === (item.comment ?? '').trim();
        const aiFlagsOnlyUpdate =
          dto.aiFlags !== undefined && statusUnchanged && commentUnchanged;

        if (!aiFlagsOnlyUpdate) {
          const snapshot = item.snapshotId
            ? await manager
              .getRepository(ShiftCarePlanSnapshot)
                .findOne({ where: { id: item.snapshotId } })
            : null;
          const sectionSummaryCategory = isOneSummaryCategory(
            snapshot?.oneSummaryCategories,
            item.category,
          );
          // SKIPPED items no longer require comments (simplified checkbox workflow)
          // Comments are only required for COMPLETED items when commentRequired is true
          // One-summary categories take a single section summary instead.
          if (
            !sectionSummaryCategory &&
            isBuiltinStatus(nextStatus, ShiftCarePlanItemStatus.COMPLETED) &&
            item.commentRequired &&
            !comment
          ) {
            throw new BadRequestException(
              'A comment is required to complete this item.',
            );
          }
        }

        const completedAt = isBuiltinStatus(
          nextStatus,
          ShiftCarePlanItemStatus.PENDING,
        )
          ? null
          : dto.completedAt
            ? new Date(dto.completedAt)
            : new Date();
        const completedByUserId = isBuiltinStatus(
          nextStatus,
          ShiftCarePlanItemStatus.PENDING,
        )
          ? null
          : (user.id ?? null);

        const updatePayload: QueryDeepPartialEntity<ShiftCarePlanItem> = {
          status: nextStatus,
          comment: comment || null,
          completedAt,
          completedByUserId,
          clientUpdatedAt: incomingClientTs,
          ...(dto.aiFlags !== undefined
            ? {
                aiFlags: dto.aiFlags as QueryDeepPartialEntity<
                  Record<string, unknown>
                > | null,
              }
            : {}),
        };
        await itemRepo.update({ id: itemId }, updatePayload);

        const keywordScanCandidate: KeywordScanCandidate | null =
          !commentUnchanged && comment
            ? {
                visitId: item.visitId,
                dspId: item.visit.dspId,
                clientId: item.clientId,
                itemLabel: item.label,
                comment,
              }
            : null;

        const nextAiFlags =
          dto.aiFlags !== undefined ? dto.aiFlags : (item.aiFlags ?? null);
        const auditEntry = resolveAuditActionFromItemUpdate({
          previousItem: item,
          nextComment: comment || null,
          nextAiFlags,
        });
        if (auditEntry) {
          await this.insertAuditEntry(
            manager.getRepository(ShiftCarePlanItemAudit),
            {
              item,
              orgId,
              actorUserId: user.id ?? null,
              actionStatus: auditEntry.action,
              aiSuggestedText: auditEntry.aiSuggestedText,
              finalSavedText: auditEntry.finalSavedText,
            },
          );
        }

        const docStatus = await this.computeDocumentationStatusInTx(
          manager,
          item.visitId,
        );
        await visitRepo.update(
          { id: item.visitId },
          {
            documentationStatus: docStatus,
            documentationIncompleteAt:
              docStatus === DocumentationStatus.INCOMPLETE ? new Date() : null,
          },
        );

        const visitAfter = await visitRepo.findOne({
          where: { id: item.visitId },
        });
        if (
          visitAfter?.endedAt &&
          docStatus === DocumentationStatus.INCOMPLETE
        ) {
          await this.actionItemService.createShiftDocumentationIncompleteAlerts(
            item.visitId,
            manager,
          );
        }
        if (docStatus === DocumentationStatus.COMPLETE) {
          await this.actionItemService.resolveShiftDocumentationIncompleteAlerts(
            item.visitId,
            manager,
          );
          await this.actionItemService.resolveIncompleteShiftEscalations(
            item.visitId,
            manager,
          );
        }

        // Emit SHIFT_DOCUMENTATION business event
        if (docStatus === DocumentationStatus.INCOMPLETE) {
          this.eventEmitter.emit(
            'entity.lifecycle',
            new EntityLifecycleEvent(
              orgId,
              'SHIFT_DOCUMENTATION',
              'INCOMPLETE',
              {
                visitId: item.visitId,
                clientId: item.clientId,
                dspId: item.visit.dspId,
                documentationStatus: docStatus,
              },
            ),
          );
        } else if (docStatus === DocumentationStatus.COMPLETE) {
          this.eventEmitter.emit(
            'entity.lifecycle',
            new EntityLifecycleEvent(
              orgId,
              'SHIFT_DOCUMENTATION',
              'COMPLETED',
              {
                visitId: item.visitId,
                clientId: item.clientId,
                dspId: item.visit.dspId,
                documentationStatus: docStatus,
              },
            ),
          );
        }

        const updatedItem = await itemRepo.findOneOrFail({
          where: { id: itemId },
        });
        return { updatedItem, keywordScan: keywordScanCandidate };
      },
    );

    if (keywordScan) {
      void this.incidentKeywordScanService.scanAndAlert({
        orgId,
        visitId: keywordScan.visitId,
        dspId: keywordScan.dspId,
        clientId: keywordScan.clientId,
        sources: [
          {
            source: `Checklist: ${keywordScan.itemLabel}`,
            text: keywordScan.comment,
          },
        ],
      });
    }

    return updatedItem;
  }

  async getSnapshotForVisit(
    visitId: string,
    user: AuthTokenPayload,
  ): Promise<{ snapshot: ShiftCarePlanSnapshot; items: ShiftCarePlanItem[] }> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.visitRepo.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      const isPeer = await this.isPeerInSameSession(visit, user.id!);
      if (!isPeer) {
        throw new ForbiddenException('Not your shift.');
      }
    }

    const snapshot = await this.snapshotRepo.findOne({
      where: { visitId, deletedAt: IsNull() },
    });
    if (!snapshot) {
      throw new NotFoundException('No snapshot for this shift.');
    }

    const items = await this.itemRepo.find({
      where: { visitId, deletedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });
    return { snapshot, items };
  }

  private async isPeerInSameSession(
    visit: Visit,
    currentDspId: string,
  ): Promise<boolean> {
    if (!visit.careSessionId) return false;
    const peerVisit = await this.visitRepo.findOne({
      where: {
        careSessionId: visit.careSessionId,
        dspId: currentDspId,
      },
    });
    return !!peerVisit;
  }

  async generateAlignSuggestion(
    shiftId: string,
    carePlanId: string,
    user: AuthTokenPayload,
    requestedStatus?: string,
    requestedComment?: string,
  ): Promise<{ suggestion: string | null; unresolved: boolean }> {
    const orgId = user.org_id;
    if (!orgId || !user.id) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.visitRepo.findOne({
      where: { id: shiftId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const item = await this.itemRepo.findOne({
      where: { id: carePlanId, visitId: shiftId, deletedAt: IsNull() },
    });
    if (!item) {
      throw new NotFoundException('Care plan item not found.');
    }

    await this.syncItemStatusForAiAssist(
      item,
      requestedStatus,
      user.id,
      requestedComment,
    );

    const refreshedItem = await this.itemRepo.findOne({
      where: { id: carePlanId, visitId: shiftId, deletedAt: IsNull() },
    });
    if (!refreshedItem) {
      throw new NotFoundException('Care plan item not found.');
    }

    const effectiveStatus = requestedStatus ?? refreshedItem.status;
    if (
      !effectiveStatus ||
      isBuiltinStatus(effectiveStatus, ShiftCarePlanItemStatus.PENDING)
    ) {
      throw new BadRequestException(
        'AI Assist is only available for non-pending care supports items.',
      );
    }

    const shiftSummaryUrl = process.env.SHIFT_SUMMARY_URL?.trim();
    const internalApiKey = process.env.SHIFT_SUMMARY_API_KEY?.trim();
    if (!shiftSummaryUrl || !internalApiKey) {
      throw new ServiceUnavailableException(
        'AI Assist service is not configured.',
      );
    }

    const alignUrl = `${shiftSummaryUrl.replace(/\/$/, '')}/api/v1/shift-care-plan-items/suggest`;
    // The DSP can ask for a suggestion before the row is saved, so send the
    // selected status/comment instead of relying on the stored (often PENDING) row.
    const effectiveComment = (
      requestedComment ??
      refreshedItem.comment ??
      ''
    ).trim();
    let responseBody: unknown;
    try {
      const response = await fetch(alignUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': internalApiKey,
          'X-Org-Id': orgId,
          'X-Caller-User-Id': user.id,
        },
        body: JSON.stringify({
          shift_id: shiftId,
          care_plan_item_ids: [carePlanId],
          care_plan_item_states: [
            {
              id: carePlanId,
              status: effectiveStatus,
              ...(effectiveComment ? { comment: effectiveComment } : {}),
            },
          ],
        }),
        // Fail fast when the AI server is down / unreachable so the FE can toast.
        signal: AbortSignal.timeout(20_000),
      });

      if (!response.ok) {
        let errorDetail = '';
        try {
          const errorBody = await response.json();
          if (errorBody && typeof errorBody === 'object') {
            const record = errorBody as Record<string, unknown>;
            errorDetail =
              (typeof record.message === 'string' && record.message) ||
              (typeof record.error === 'string' && record.error) ||
              JSON.stringify(errorBody);
          }
        } catch {
          errorDetail = await response.text().catch(() => '');
        }
        this.logger.warn(
          `Care plan suggest failed for shift ${shiftId}, care plan ${carePlanId}: HTTP ${response.status}${errorDetail ? ` — ${errorDetail}` : ''}`,
        );
        return { suggestion: null, unresolved: true };
      }

      responseBody = await response.json();
    } catch (error) {
      this.logger.warn(
        `Care plan suggest request failed for shift ${shiftId}: ${error}`,
      );
      throw new ServiceUnavailableException(
        'AI Assist service is temporarily unavailable.',
      );
    }

    const suggestion = extractAlignSuggestionForItem(
      responseBody,
      refreshedItem,
    );

    if (suggestion) {
      await this.insertAuditEntry(this.auditRepo, {
        item: refreshedItem,
        orgId,
        actorUserId: user.id,
        actionStatus: ShiftCarePlanItemAuditAction.SUGGESTION_GENERATED,
        aiSuggestedText: suggestion,
        finalSavedText: null,
      });
    }

    return {
      suggestion,
      unresolved: !suggestion,
    };
  }

  async generateShiftNote(
    visitId: string,
    user: AuthTokenPayload,
    options?: { mode?: ShiftNoteGenerateMode; existingNotes?: string },
  ): Promise<{
    notes: string;
    mode: ShiftNoteGenerateMode;
    nothingNew: boolean;
  }> {
    const orgId = user.org_id;
    if (!orgId || !user.id) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.visitRepo.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const requestedMode = options?.mode ?? ShiftNoteGenerateMode.REWRITE;
    const existingNotes = options?.existingNotes?.trim() || undefined;
    if (requestedMode === ShiftNoteGenerateMode.APPEND && !existingNotes) {
      throw new BadRequestException(
        'Existing shift notes are required to add to the note.',
      );
    }

    try {
      const { data } = await this.shiftSummaryClient.generateShiftNote(
        visitId,
        { orgId, userId: user.id },
        { mode: requestedMode, existingNotes },
      );
      const notes = data.notes?.trim() ?? '';
      const mergedNotes =
        await this.medicalProfessionalVisitService.mergeSummariesIntoNotes(
          visitId,
          notes,
        );
      const nothingNew =
        (Boolean(data.nothing_new) || !notes) &&
        mergedNotes.trim() === (existingNotes ?? '').trim();

      // Append mode legitimately returns nothing when the note already covers
      // every detail; only rewrite mode must always produce text.
      if (!mergedNotes && requestedMode === ShiftNoteGenerateMode.REWRITE) {
        throw new ServiceUnavailableException(
          'AI Assist returned an empty shift note.',
        );
      }

      return {
        notes: mergedNotes,
        mode: (data.mode as ShiftNoteGenerateMode) ?? requestedMode,
        nothingNew,
      };
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof ForbiddenException ||
        error instanceof NotFoundException ||
        error instanceof ServiceUnavailableException
      ) {
        throw error;
      }
      this.logger.warn(
        `Shift note generation failed for visit ${visitId}: ${error}`,
      );
      throw new ServiceUnavailableException(
        'AI Assist service is temporarily unavailable.',
      );
    }
  }

  async listAuditLogsForItem(
    itemId: string,
    user: AuthTokenPayload,
  ): Promise<
    Array<{
      id: string;
      itemLabel: string;
      aiSuggestedText: string | null;
      finalSavedText: string | null;
      actionStatus: ShiftCarePlanItemAuditAction;
      statusLabel: string;
      actorUserId: string | null;
      actorName: string | null;
      createdAt: string;
    }>
  > {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const item = await this.itemRepo.findOne({
      where: { id: itemId, deletedAt: IsNull() },
      relations: { visit: true },
    });
    if (!item) {
      throw new NotFoundException('Shift care plan item not found.');
    }
    if (item.visit.orgId !== orgId) {
      throw new ForbiddenException('Item not in your organization.');
    }
    if (user.role === Roles.DSP && item.visit.dspId !== user.id) {
      throw new ForbiddenException('Cannot view logs for another DSP.');
    }

    const rows = await this.auditRepo.find({
      where: { itemId, orgId },
      relations: { actorUser: true },
      order: { createdAt: 'DESC' },
    });

    return rows.map((row) => ({
      id: row.id,
      itemLabel: row.itemLabel,
      aiSuggestedText: row.aiSuggestedText,
      finalSavedText: row.finalSavedText,
      actionStatus: row.actionStatus,
      statusLabel: mapAuditActionLabel(row.actionStatus),
      actorUserId: row.actorUserId,
      actorName: row.actorUser
        ? `${row.actorUser.firstName} ${row.actorUser.lastName}`.trim()
        : null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  private async insertAuditEntry(
    repo: Repository<ShiftCarePlanItemAudit>,
    params: {
      item: ShiftCarePlanItem;
      orgId: string;
      actorUserId: string | null;
      actionStatus: ShiftCarePlanItemAuditAction;
      aiSuggestedText?: string | null;
      finalSavedText?: string | null;
    },
  ): Promise<void> {
    await repo.insert({
      itemId: params.item.id,
      visitId: params.item.visitId,
      orgId: params.orgId,
      itemLabel: params.item.label,
      aiSuggestedText: params.aiSuggestedText ?? null,
      finalSavedText: params.finalSavedText ?? null,
      actionStatus: params.actionStatus,
      actorUserId: params.actorUserId,
    });
  }

  private async syncItemStatusForAiAssist(
    item: ShiftCarePlanItem,
    requestedStatus: string | undefined,
    userId: string,
    requestedComment?: string,
  ): Promise<void> {
    if (
      !requestedStatus ||
      isBuiltinStatus(requestedStatus, ShiftCarePlanItemStatus.PENDING)
    ) {
      return;
    }

    const comment = (requestedComment ?? item.comment ?? '').trim();

    // SKIPPED items no longer require comments (simplified checkbox workflow)
    if (
      isBuiltinStatus(requestedStatus, ShiftCarePlanItemStatus.COMPLETED) &&
      item.commentRequired &&
      !comment
    ) {
      return;
    }

    const statusUnchanged = item.status === requestedStatus;
    const commentUnchanged =
      comment === (item.comment ?? '').trim() || (!comment && !item.comment);
    if (statusUnchanged && commentUnchanged) {
      return;
    }

    await this.itemRepo.update(
      { id: item.id },
      {
        status: requestedStatus,
        completedAt: new Date(),
        completedByUserId: userId,
        clientUpdatedAt: new Date(),
        ...(comment ? { comment } : {}),
      },
    );
  }

  async getAutofillCandidate(
    visitId: string,
    user: AuthTokenPayload,
    rephraseNotes = false,
  ): Promise<ShiftAutofillCandidateResponseDto> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.visitRepo.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Visit not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const currentSnapshot = await this.snapshotRepo.findOne({
      where: { visitId, deletedAt: IsNull() },
    });
    if (!currentSnapshot) {
      return this.autofillIneligible(visitId, 'NO_CURRENT_SNAPSHOT');
    }

    const currentItems = await this.itemRepo.find({
      where: { visitId, deletedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });

    const priorVisit = await this.visitRepo
      .createQueryBuilder('visit')
      .innerJoin(
        ShiftCarePlanSnapshot,
        'snapshot',
        'snapshot.visit_id = visit.id AND snapshot.deleted_at IS NULL',
      )
      .where('visit.org_id = :orgId', { orgId })
      .andWhere('visit.caregiver_id = :dspId', { dspId: visit.dspId })
      .andWhere('visit.patient_id = :clientId', { clientId: visit.clientId })
      .andWhere('visit.status IN (:...statuses)', {
        statuses: AUTOFILL_SOURCE_STATUSES,
      })
      .andWhere('visit.id != :currentVisitId', { currentVisitId: visitId })
      .andWhere('snapshot.source_care_plan_labels_hash = :hash', {
        hash: currentSnapshot.sourceCarePlanLabelsHash,
      })
      .orderBy('visit.submitted_at', 'DESC', 'NULLS LAST')
      .addOrderBy('visit.ended_at', 'DESC', 'NULLS LAST')
      .limit(1)
      .getOne();

    if (!priorVisit) {
      return this.autofillIneligible(visitId, 'NO_PRIOR_VISIT');
    }

    const priorSnapshot = await this.snapshotRepo.findOne({
      where: { visitId: priorVisit.id, deletedAt: IsNull() },
    });
    if (!priorSnapshot) {
      return this.autofillIneligible(visitId, 'NO_PRIOR_SNAPSHOT');
    }

    if (
      priorSnapshot.sourceCarePlanLabelsHash !==
      currentSnapshot.sourceCarePlanLabelsHash
    ) {
      return this.autofillIneligible(visitId, 'CARE_PLAN_CHANGED');
    }

    const priorItems = await this.itemRepo.find({
      where: { visitId: priorVisit.id, deletedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });

    if (!shiftCarePlanItemDefinitionsMatch(currentItems, priorItems)) {
      return this.autofillIneligible(visitId, 'ITEM_DEFINITIONS_DIFFER');
    }

    const sortedCurrent = sortItemsByDefinitionSignature(currentItems);
    const sortedPrior = sortItemsByDefinitionSignature(priorItems);

    let notes = priorVisit.notes ?? null;
    let notesRephrased = false;
    let notesRephraseFailed = false;

    if (rephraseNotes && (notes ?? '').trim()) {
      const shiftSummaryUrl = process.env.SHIFT_SUMMARY_URL?.trim();
      const internalApiKey = process.env.SHIFT_SUMMARY_API_KEY?.trim();
      if (!shiftSummaryUrl || !internalApiKey) {
        this.logger.warn(
          `Autofill note rephrase skipped for visit ${visitId}: SHIFT_SUMMARY_URL or SHIFT_SUMMARY_API_KEY not configured`,
        );
        notesRephraseFailed = true;
      } else {
        try {
          const { data } = await this.shiftSummaryClient.rephraseText(
            notes.trim(),
            {
              orgId,
              userId: user.id,
            },
          );
          if (data.rephrased_text?.trim()) {
            notes = data.rephrased_text.trim();
            notesRephrased = true;
          } else {
            notesRephraseFailed = true;
          }
        } catch (error) {
          this.logger.warn(
            `Autofill note rephrase failed for visit ${visitId}: ${error}`,
          );
          notesRephraseFailed = true;
        }
      }
    }

    const visitPrefill: ShiftAutofillVisitPrefillDto = {
      serviceType: priorVisit.serviceType ?? null,
      notes,
      clientPresent: Boolean(priorVisit.clientPresent),
      clientPresentNote: priorVisit.clientPresentNote ?? null,
      medicationReviewed: Boolean(priorVisit.medicationReviewed),
      medicationReviewedNote: priorVisit.medicationReviewedNote ?? null,
      followUp: Boolean(priorVisit.followUp),
      followUpNote: priorVisit.followUpNote ?? null,
      safetyCheck: Boolean(priorVisit.safetyCheck),
      safetyCheckNote: priorVisit.safetyCheckNote ?? null,
    };

    const itemPrefill: ShiftAutofillItemPrefillDto[] = sortedCurrent.map(
      (current, index) => ({
        itemId: current.id,
        sourceLabelKey: current.sourceLabelKey,
        status: sortedPrior[index].status,
        comment: sortedPrior[index].comment ?? null,
      }),
    );

    return {
      eligible: true,
      sourceVisitId: priorVisit.id,
      visitPrefill,
      itemPrefill,
      ...(rephraseNotes ? { notesRephrased, notesRephraseFailed } : {}),
    };
  }

  async listPriorItemsForClient(
    clientId: string,
    sinceIso: string | undefined,
    user: AuthTokenPayload,
  ): Promise<ShiftCarePlanItem[]> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const since = sinceIso
      ? new Date(sinceIso)
      : new Date(Date.now() - DEFAULT_HISTORY_DAYS * 24 * 60 * 60 * 1000);

    return this.itemRepo
      .createQueryBuilder('item')
      .innerJoin('item.visit', 'visit')
      .where('item.client_id = :clientId', { clientId })
      .andWhere('visit.org_id = :orgId', { orgId })
      .andWhere('item.deleted_at IS NULL')
      .andWhere('item.status = :status', {
        status: ShiftCarePlanItemStatus.COMPLETED,
      })
      .andWhere('item.completed_at >= :since', { since })
      .andWhere('visit.status NOT IN (:...excludedStatuses)', {
        excludedStatuses: NON_CARE_VISIT_STATUSES,
      })
      .orderBy('item.completed_at', 'DESC')
      .getMany();
  }

  async computeDocumentationStatus(
    visitId: string,
  ): Promise<DocumentationStatus> {
    return this.dataSource.transaction((manager) =>
      this.computeDocumentationStatusInTx(manager, visitId),
    );
  }

  private async computeDocumentationStatusInTx(
    manager: EntityManager,
    visitId: string,
  ): Promise<DocumentationStatus> {
    const items = await this.pruneDuplicateLabelItemsInTx(manager, visitId);
    if (items.length === 0) {
      return DocumentationStatus.COMPLETE;
    }

    const visit = await manager.getRepository(Visit).findOne({
      where: { id: visitId },
      select: ['id', 'orgId'],
    });
    const orgConfigs = visit?.orgId
      ? await manager.getRepository(SystemConfig).find({
          where: {
            orgId: visit.orgId,
            category: In([
              SystemConfigCategory.CARE_PLAN_CATEGORY,
              SystemConfigCategory.CARE_PLAN_OPTION,
            ]),
          },
        })
      : [];
    const categoryConfigs = orgConfigs.filter(
      (row) => row.category === SystemConfigCategory.CARE_PLAN_CATEGORY,
    );
    // Items revealed by an unchecked "If checked, show" trigger are hidden
    // from the DSP, so they cannot block documentation.
    const hiddenLabels = hiddenLinkedItemLabels(
      items.map((item) => ({
        label: item.label,
        checked: isCheckedStatus(item.status),
      })),
      orgConfigs.filter(
        (row) => row.category === SystemConfigCategory.CARE_PLAN_OPTION,
      ),
    );

    const snapshot = await manager
      .getRepository(ShiftCarePlanSnapshot)
      .findOne({ where: { visitId, deletedAt: IsNull() } });
    const oneSummaryCategories = snapshot?.oneSummaryCategories ?? null;
    if (
      categoriesMissingSectionSummary(
        items,
        oneSummaryCategories,
        snapshot?.sectionSummaries,
      ).length > 0
    ) {
      return DocumentationStatus.INCOMPLETE;
    }

    for (const item of items) {
      if (hiddenLabels.has(carePlanLinkLabelKey(item.label))) {
        continue;
      }
      // Required items that are not checked are incomplete
      if (
        item.isRequired &&
        isBuiltinStatus(item.status, ShiftCarePlanItemStatus.PENDING)
      ) {
        return DocumentationStatus.INCOMPLETE;
      }
      if (isBuiltinStatus(item.status, ShiftCarePlanItemStatus.PENDING)) {
        if (this.pendingRequiresChange(item.category, categoryConfigs)) {
          return DocumentationStatus.INCOMPLETE;
        }
        continue;
      }
      const comment = (item.comment ?? '').trim();
      // SKIPPED items no longer require comments (simplified checkbox workflow)
      // One-summary categories are covered by the section summary check above.
      if (
        !isOneSummaryCategory(oneSummaryCategories, item.category) &&
        isBuiltinStatus(item.status, ShiftCarePlanItemStatus.COMPLETED) &&
        item.commentRequired &&
        !comment
      ) {
        return DocumentationStatus.INCOMPLETE;
      }
    }
    return DocumentationStatus.COMPLETE;
  }

  /**
   * Pending blocks documentation when the category's Pending status has
   * requireChange (Do not accept without change). Missing config keeps the
   * legacy rule (Pending is incomplete).
   */
  private pendingRequiresChange(
    categoryKey: string | null | undefined,
    categoryConfigs: SystemConfig[],
  ): boolean {
    const key = (categoryKey || 'CHECKLIST').trim().toUpperCase();
    const match = categoryConfigs.find(
      (row) =>
        String(row.metadata?.key || '')
          .trim()
          .toUpperCase() === key,
    );
    const options = match?.metadata?.statusOptions;
    if (!Array.isArray(options) || options.length === 0) {
      return true;
    }
    const pending = options.find(
      (opt) =>
        String((opt as { key?: string })?.key || '')
          .trim()
          .toUpperCase() === 'PENDING',
    ) as { requireChange?: boolean } | undefined;
    if (!pending) return true;
    return pending.requireChange === true;
  }

  /**
   * Soft-delete accidental duplicate rows for the same care-plan label
   * (e.g. concurrent snapshot create). Keeps COMPLETED/SKIPPED over PENDING.
   */
  private async pruneDuplicateLabelItemsInTx(
    manager: EntityManager,
    visitId: string,
  ): Promise<ShiftCarePlanItem[]> {
    const itemRepo = manager.getRepository(ShiftCarePlanItem);
    const items = await itemRepo.find({
      where: { visitId, deletedAt: IsNull() },
    });
    if (items.length <= 1) return items;

    const byLabel = new Map<string, ShiftCarePlanItem[]>();
    for (const item of items) {
      const key = item.sourceLabelKey || item.id;
      const group = byLabel.get(key) ?? [];
      group.push(item);
      byLabel.set(key, group);
    }

    const keepIds = new Set<string>();
    for (const group of byLabel.values()) {
      if (group.length === 1) {
        keepIds.add(group[0].id);
        continue;
      }

      const kind = group[0].frequencyKind;
      if (kind === CarePlanFrequencyKind.N_TIMES_PER_DAY) {
        const max = Math.max(1, group[0].timesPerDay ?? 1);
        const sorted = [...group].sort((a, b) => {
          const aPending = isBuiltinStatus(
            a.status,
            ShiftCarePlanItemStatus.PENDING,
          )
            ? 1
            : 0;
          const bPending = isBuiltinStatus(
            b.status,
            ShiftCarePlanItemStatus.PENDING,
          )
            ? 1
            : 0;
          if (aPending !== bPending) return aPending - bPending;
          return (
            new Date(b.clientUpdatedAt).getTime() -
            new Date(a.clientUpdatedAt).getTime()
          );
        });
        sorted.slice(0, max).forEach((item) => keepIds.add(item.id));
        continue;
      }

      const preferred = group.reduce((best, item) => {
        const bestPending = isBuiltinStatus(
          best.status,
          ShiftCarePlanItemStatus.PENDING,
        );
        const itemPending = isBuiltinStatus(
          item.status,
          ShiftCarePlanItemStatus.PENDING,
        );
        if (bestPending !== itemPending) {
          return bestPending ? item : best;
        }
        const bestTs = new Date(best.clientUpdatedAt).getTime();
        const itemTs = new Date(item.clientUpdatedAt).getTime();
        if (itemTs > bestTs) return item;
        if (bestTs > itemTs) return best;
        const bestComment = (best.comment ?? '').trim();
        const itemComment = (item.comment ?? '').trim();
        if (itemComment && !bestComment) return item;
        return best;
      });
      keepIds.add(preferred.id);
    }

    const now = new Date();
    const orphans = items.filter((item) => !keepIds.has(item.id));
    for (const orphan of orphans) {
      await itemRepo.update(
        { id: orphan.id },
        {
          deletedAt: now,
        },
      );
    }

    return items.filter((item) => keepIds.has(item.id));
  }

  private validateBulkItemPayload(
    item: BulkUpsertSnapshotDto['items'][number],
    sectionSummaryCategory = false,
  ) {
    if (
      item.frequencyKind === CarePlanFrequencyKind.EVERY_N_HOURS &&
      !item.intervalHours
    ) {
      throw new BadRequestException(
        `Item ${item.id}: intervalHours required for EVERY_N_HOURS.`,
      );
    }
    if (
      item.frequencyKind === CarePlanFrequencyKind.N_TIMES_PER_DAY &&
      !item.timesPerDay
    ) {
      throw new BadRequestException(
        `Item ${item.id}: timesPerDay required for N_TIMES_PER_DAY.`,
      );
    }
    const timingError = validateCarePlanTiming(item);
    if (timingError) {
      throw new BadRequestException(`Item ${item.id}: ${timingError}`);
    }
    if (
      !isBuiltinStatus(item.status, ShiftCarePlanItemStatus.PENDING) &&
      (!item.completedAt || !item.completedByUserId)
    ) {
      throw new BadRequestException(
        `Item ${item.id}: completedAt and completedByUserId required when status != PENDING.`,
      );
    }
    // SKIPPED items no longer require comments (simplified checkbox workflow)
    // One-summary categories take a single section summary instead.
    if (
      !sectionSummaryCategory &&
      isBuiltinStatus(item.status, ShiftCarePlanItemStatus.COMPLETED) &&
      item.commentRequired &&
      !(item.comment ?? '').trim()
    ) {
      throw new BadRequestException(
        `Item ${item.id}: comment required to complete this item.`,
      );
    }
  }

  /**
   * Merge incoming section summaries into the stored map. Only categories
   * that had "One Summary for Entire Section" enabled at snapshot time accept
   * a summary.
   */
  private resolveSectionSummaries(
    existing: Record<string, string> | null | undefined,
    incoming: Record<string, unknown> | null | undefined,
    oneSummaryCategories: string[] | null | undefined,
  ): Record<string, string> | null {
    if (incoming !== null && incoming !== undefined) {
      if (typeof incoming !== 'object' || Array.isArray(incoming)) {
        throw new BadRequestException('sectionSummaries must be an object.');
      }
      for (const [key, value] of Object.entries(incoming)) {
        const hasText = typeof value === 'string' && value.trim().length > 0;
        if (hasText && !isOneSummaryCategory(oneSummaryCategories, key)) {
          throw new BadRequestException(
            `Category ${key} does not use one summary for the entire section.`,
          );
        }
      }
    }
    try {
      return mergeSectionSummaries(existing, incoming ?? {});
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Invalid section summary.',
      );
    }
  }
}
