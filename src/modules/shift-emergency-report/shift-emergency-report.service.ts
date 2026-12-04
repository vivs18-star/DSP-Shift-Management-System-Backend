import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import moment from 'moment';
import { Repository } from 'typeorm';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { ActionItemService } from '@modules/action-item/action-item.service';
import { ShiftSummaryClient } from '@modules/ai-assist/shift-summary.client';
import { EmergencyPlanService } from '@modules/emergency-plan/emergency-plan.service';
import { EmergencyPlan } from '@modules/emergency-plan/entities/emergency-plan.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { CreateShiftEmergencyReportDto } from './dto/create-shift-emergency-report.dto';
import {
  buildEmergencyPlanMatchText,
  EMERGENCY_PLAN_MIN_MATCH_PERCENT,
  matchEmergencyPlanByKeywords,
  type EmergencyPlanMatchCandidate,
  type EmergencyPlanRankedMatch,
} from './emergency-plan-match.util';
import { ShiftEmergencyReport } from './entities/shift-emergency-report.entity';

export type ShiftEmergencyActivationPlanView = {
  id: string;
  name: string;
  template?: { id: string; name: string } | null;
  formSubmission?: {
    id: string;
    data?: Record<string, unknown>;
    templateVersion?: { schema?: unknown; version?: number } | null;
  } | null;
  planTemplateVersion: number | null;
};

export type ShiftEmergencyQualifiedPlanView = {
  id: string;
  name: string;
  matchPercent: number;
};

export type ShiftEmergencyQualifiedPlanOption = {
  matchPercent: number;
  plan: ShiftEmergencyActivationPlanView;
};

export type ShiftEmergencyActivationResult = {
  report: ShiftEmergencyReport;
  emergencyCategoryIdentified: string | null;
  planMatched: boolean;
  /** Match confidence for displayedPlan (highest score ≥ 80%). */
  planMatchPercent: number | null;
  /** All approved plans scoring ≥ 80%, highest first (for DSP plan picker). */
  qualifiedPlans: ShiftEmergencyQualifiedPlanOption[];
  /** @deprecated Use qualifiedPlans.slice(1) — kept for older clients. */
  otherQualifiedPlans: ShiftEmergencyQualifiedPlanView[];
  displayedPlan: ShiftEmergencyActivationPlanView | null;
  staffNotified: boolean;
};

@Injectable()
export class ShiftEmergencyReportService {
  private readonly logger = new Logger(ShiftEmergencyReportService.name);

  constructor(
    @InjectRepository(ShiftEmergencyReport)
    private readonly reportRepo: Repository<ShiftEmergencyReport>,
    @InjectRepository(Visit)
    private readonly visitRepo: Repository<Visit>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly emergencyPlanService: EmergencyPlanService,
    private readonly actionItemService: ActionItemService,
    private readonly shiftSummaryClient: ShiftSummaryClient,
  ) {}

  async create(
    dto: CreateShiftEmergencyReportDto,
    user: AuthTokenPayload,
  ): Promise<ShiftEmergencyActivationResult> {
    const orgId = user.org_id;
    if (!orgId) {
      throw new BadRequestException('Organization not found');
    }

    const visit = await this.assertCanWriteToShift(dto.visitId, orgId, user);
    const whatHappened = dto.whatHappened.trim();
    if (!whatHappened) {
      throw new BadRequestException('What happened is required.');
    }

    const [client, dsp] = await Promise.all([
      visit.clientId
        ? this.patientRepo.findOne({ where: { id: visit.clientId } })
        : Promise.resolve(null),
      visit.dspId
        ? this.userRepo.findOne({ where: { id: visit.dspId } })
        : Promise.resolve(null),
    ]);

    const clientName = this.formatName(
      client?.firstName,
      client?.lastName,
      'Client',
    );
    const dspName = this.formatName(dsp?.firstName, dsp?.lastName, 'DSP');

    const candidatePlans =
      await this.emergencyPlanService.findFormPlansForClient(
        orgId,
        visit.clientId ?? null,
      );

    const matchCandidates = this.toMatchCandidates(candidatePlans);
    const llmMatch = await this.tryLlmMatch(
      whatHappened,
      matchCandidates,
      orgId,
      user.id,
    );
    const keywordMatch = matchEmergencyPlanByKeywords(
      whatHappened,
      matchCandidates,
    );

    const selectedPlanId = llmMatch?.planId ?? keywordMatch.planId;
    const rankedMatches: EmergencyPlanRankedMatch[] = llmMatch?.rankedMatches
      ?.length
      ? llmMatch.rankedMatches
      : keywordMatch.rankedMatches;
    const qualifiedPlans = this.buildQualifiedPlanOptions(
      rankedMatches,
      candidatePlans,
      selectedPlanId,
      llmMatch,
      keywordMatch,
    );
    const autoSelected = qualifiedPlans[0] ?? null;
    const planMatchPercent = autoSelected?.matchPercent ?? null;
    const otherQualifiedPlans = qualifiedPlans.slice(1).map((entry) => ({
      id: entry.plan.id,
      name: entry.plan.name,
      matchPercent: entry.matchPercent,
    }));
    const emergencyCategory =
      llmMatch?.categoryLabel ??
      keywordMatch.categoryLabel ??
      (selectedPlanId
        ? (candidatePlans.find((p) => p.id === selectedPlanId)?.name ?? null)
        : null);

    const matchedPlan = autoSelected
      ? (candidatePlans.find((p) => p.id === autoSelected.plan.id) ?? null)
      : null;

    const planTemplateVersion =
      matchedPlan?.formSubmission?.templateVersion?.version ?? null;

    let staffNotified = false;
    let notificationStatus: string | null = 'PENDING';
    let actionItemId: string | null = null;

    const report = await this.reportRepo.save(
      this.reportRepo.create({
        orgId,
        visitId: visit.id,
        clientId: visit.clientId ?? null,
        dspId: visit.dspId ?? null,
        whatHappened,
        emergencyCategory,
        emergencyPlanId: matchedPlan?.id ?? null,
        emergencyPlanName: matchedPlan?.name ?? null,
        planTemplateVersion,
        createdBy: user.id ?? null,
        staffNotified: false,
        notificationStatus,
      }),
    );

    try {
      const planShownLabel = matchedPlan?.name ?? 'No matching approved plan';
      const alertDetails = [
        `Emergency Button was hit. This is what we showed them.`,
        '',
        `DSP reported: "${whatHappened}"`,
        `Emergency identified: ${emergencyCategory ?? 'Not identified'}`,
        `Plan shown: ${planShownLabel}`,
        `Time: ${moment().format('h:mm A')}`,
      ].join('\n');

      const actionItem =
        await this.actionItemService.createEmergencyButtonAlert({
          orgId,
          visitId: visit.id,
          dspId: visit.dspId ?? null,
          clientId: visit.clientId ?? null,
          title: `Emergency Button Activated — ${clientName}`,
          details: alertDetails,
          context: {
            actionType: 'EMERGENCY_BUTTON_ACTIVATED',
            shiftEmergencyReportId: report.id,
            dspName,
            clientName,
            dspReported: whatHappened,
            emergencyCategoryIdentified: emergencyCategory,
            planShown: planShownLabel,
            emergencyPlanId: matchedPlan?.id ?? null,
            planTemplateVersion,
          },
        });
      actionItemId = actionItem.id;
      staffNotified = true;
      notificationStatus = 'SENT';
    } catch {
      this.logger.warn(
        `Emergency staff notification failed for report ${report.id}`,
      );
      notificationStatus = 'FAILED';
    }

    await this.reportRepo.update(report.id, {
      actionItemId,
      staffNotified,
      notificationStatus,
    });

    const savedReport = await this.reportRepo.findOneOrFail({
      where: { id: report.id },
    });

    return {
      report: savedReport,
      emergencyCategoryIdentified: emergencyCategory,
      planMatched: Boolean(matchedPlan),
      planMatchPercent,
      qualifiedPlans,
      otherQualifiedPlans,
      displayedPlan: autoSelected?.plan ?? null,
      staffNotified,
    };
  }

  private resolveMatchPercentForPlan(
    planId: string,
    llmMatch: {
      planId: string | null;
      matchPercent: number | null;
    } | null,
    keywordMatch: { planId: string | null; matchPercent: number | null },
    rankedMatches: EmergencyPlanRankedMatch[],
  ): number | null {
    if (llmMatch?.planId === planId && llmMatch.matchPercent != null) {
      return llmMatch.matchPercent;
    }
    if (keywordMatch.planId === planId && keywordMatch.matchPercent != null) {
      return keywordMatch.matchPercent;
    }
    const fromRanked = rankedMatches.find((m) => m.planId === planId);
    return fromRanked?.matchPercent ?? null;
  }

  private buildQualifiedPlanOptions(
    rankedMatches: EmergencyPlanRankedMatch[],
    plans: EmergencyPlan[],
    selectedPlanId: string | null,
    llmMatch: {
      planId: string | null;
      matchPercent: number | null;
    } | null,
    keywordMatch: { planId: string | null; matchPercent: number | null },
  ): ShiftEmergencyQualifiedPlanOption[] {
    const byId = new Map(plans.map((p) => [p.id, p]));
    const fromRanked = rankedMatches
      .filter(
        (m) =>
          m.matchPercent >= EMERGENCY_PLAN_MIN_MATCH_PERCENT &&
          byId.has(m.planId),
      )
      .sort((a, b) => b.matchPercent - a.matchPercent)
      .map((m) => {
        const plan = byId.get(m.planId)!;
        const planTemplateVersion =
          plan.formSubmission?.templateVersion?.version ?? null;
        return {
          matchPercent: m.matchPercent,
          plan: this.toPlanView(plan, planTemplateVersion),
        };
      });

    if (fromRanked.length) {
      return fromRanked;
    }

    if (!selectedPlanId || !byId.has(selectedPlanId)) {
      return [];
    }

    const plan = byId.get(selectedPlanId)!;
    const planTemplateVersion =
      plan.formSubmission?.templateVersion?.version ?? null;
    const matchPercent = this.resolveMatchPercentForPlan(
      selectedPlanId,
      llmMatch,
      keywordMatch,
      rankedMatches,
    );
    return [
      {
        matchPercent: matchPercent ?? EMERGENCY_PLAN_MIN_MATCH_PERCENT,
        plan: this.toPlanView(plan, planTemplateVersion),
      },
    ];
  }

  private toMatchCandidates(
    plans: EmergencyPlan[],
  ): EmergencyPlanMatchCandidate[] {
    return plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      scope: plan.scope,
      matchText: buildEmergencyPlanMatchText({
        name: plan.name,
        templateName: plan.template?.name ?? null,
        formData: plan.formSubmission?.data ?? null,
      }),
    }));
  }

  private toPlanView(
    plan: EmergencyPlan,
    planTemplateVersion: number | null,
  ): ShiftEmergencyActivationPlanView {
    return {
      id: plan.id,
      name: plan.name,
      template: plan.template
        ? { id: plan.template.id, name: plan.template.name }
        : null,
      formSubmission: plan.formSubmission
        ? {
            id: plan.formSubmission.id,
            data: plan.formSubmission.data,
            templateVersion: plan.formSubmission.templateVersion
              ? {
                  schema: plan.formSubmission.templateVersion.schema,
                  version: plan.formSubmission.templateVersion.version,
                }
              : null,
          }
        : null,
      planTemplateVersion,
    };
  }

  private async tryLlmMatch(
    statement: string,
    candidates: EmergencyPlanMatchCandidate[],
    orgId: string,
    userId?: string,
  ): Promise<{
    planId: string | null;
    categoryLabel: string | null;
    matchPercent: number | null;
    rankedMatches: EmergencyPlanRankedMatch[];
  } | null> {
    if (!candidates.length) {
      return null;
    }
    try {
      const { data } = await this.shiftSummaryClient.matchEmergencyPlan(
        {
          dsp_statement: statement,
          candidates: candidates.map((c) => ({
            plan_id: c.id,
            name: c.name,
            match_hints: c.matchText.slice(0, 2000),
          })),
        },
        { orgId, userId },
      );
      const categoryLabel = data.emergency_category ?? null;
      const rankedMatches: EmergencyPlanRankedMatch[] = (
        data.ranked_matches ?? []
      )
        .map((row) => ({
          planId: row.plan_id,
          matchPercent: Number(row.match_percent),
        }))
        .filter(
          (row) =>
            candidates.some((c) => c.id === row.planId) &&
            Number.isFinite(row.matchPercent),
        );
      if (!data.matched_plan_id) {
        return {
          planId: null,
          categoryLabel,
          matchPercent: null,
          rankedMatches,
        };
      }
      const valid = candidates.some((c) => c.id === data.matched_plan_id);
      const matchPercent =
        data.match_percent != null ? Number(data.match_percent) : null;
      if (
        matchPercent != null &&
        matchPercent < EMERGENCY_PLAN_MIN_MATCH_PERCENT
      ) {
        return {
          planId: null,
          categoryLabel,
          matchPercent,
          rankedMatches,
        };
      }
      return {
        planId: valid ? data.matched_plan_id : null,
        categoryLabel,
        matchPercent: valid ? matchPercent : null,
        rankedMatches,
      };
    } catch {
      return null;
    }
  }

  private formatName(
    first?: string | null,
    last?: string | null,
    fallback = 'Unknown',
  ): string {
    const name = [first, last].filter(Boolean).join(' ').trim();
    return name || fallback;
  }

  private async assertCanWriteToShift(
    visitId: string,
    orgId: string,
    user: AuthTokenPayload,
  ): Promise<Visit> {
    const visit = await this.visitRepo.findOne({
      where: { id: visitId, orgId },
    });
    if (!visit) {
      throw new NotFoundException('Shift not found.');
    }
    if (user.role === Roles.DSP && visit.dspId !== user.id) {
      throw new ForbiddenException('Not your shift.');
    }
    return visit;
  }
}
