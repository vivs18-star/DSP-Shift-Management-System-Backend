import { randomUUID } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { successResponse } from '@common/utils';
import { DashboardService } from '@modules/dashboard/dashboard.service';
import { AiAssistService } from '@modules/ai-assist/ai-assist.service';
import { VisitService } from '@modules/visit/visit.service';
import {
  AiAnalyticsAgentClient,
  AiAnalyticsAgentChatResponse,
} from './ai-analytics-agent.client';
import { AiAnalyticsSessionService } from './ai-analytics-session.service';
import { AiAnalyticsToolRegistry } from './tools/registry';
import type { AiAnalyticsChatRequestDto } from './dto/chat.dto';
import { AiAnalyticsSqlProvider } from './ai-analytics-sql.provider';
import { AiAnalyticsPrincipalService } from './ai-analytics-principal.service';
import { buildAnalyticsSummary } from './ai-analytics.summary';
import { truncateAnalyticsConversationHistory } from './utils/conversation-history.util';
import { AI_ANALYTICS_USER_ERROR_MESSAGE } from './ai-analytics.constants';

type OperationalRiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';

const OPERATIONAL_RISK_LEVELS: readonly OperationalRiskLevel[] = [
  'Low',
  'Medium',
  'High',
  'Critical',
];

/** Agent responses are untyped JSON — only pass real strings through. */
function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asRiskLevel(value: unknown): OperationalRiskLevel {
  return OPERATIONAL_RISK_LEVELS.includes(value as OperationalRiskLevel)
    ? (value as OperationalRiskLevel)
    : 'Low';
}

/** Metric values from untyped payloads: numbers/strings pass, else 0. */
function asMetricValue(value: unknown): number | string {
  return typeof value === 'number' || typeof value === 'string' ? value : 0;
}

/**
 * First usable primitive as text. Objects are skipped so they never render
 * as "[object Object]". Real strings pass through, including "0".
 */
function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = asText(value);
    if (text) return text;
    if ((typeof value === 'number' || typeof value === 'boolean') && value) {
      return String(value);
    }
  }
  return '';
}

function countOf(value: unknown): number {
  if (typeof value === 'number') return value;
  const parsed = typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

@Injectable()
export class AiAnalyticsService {
  private readonly logger = new Logger(AiAnalyticsService.name);

  constructor(
    private readonly agentClient: AiAnalyticsAgentClient,
    private readonly sessionService: AiAnalyticsSessionService,
    private readonly toolRegistry: AiAnalyticsToolRegistry,
    private readonly dashboardService: DashboardService,
    private readonly aiAssistService: AiAssistService,
    private readonly visitService: VisitService,
    private readonly sqlProvider: AiAnalyticsSqlProvider,
    private readonly principalService: AiAnalyticsPrincipalService,
  ) {}

  async getSummary(orgId: string) {
    const [
      dashboard,
      aiAssist,
      docBacklog,
      actionCenter,
      supportTickets,
      runningShifts,
    ] = await Promise.all([
      this.dashboardService.getStats(orgId),
      this.aiAssistService.getStats(orgId),
      this.sqlProvider.getDocumentationBacklog(orgId),
      this.sqlProvider.getActionCenterSummary(orgId),
      this.sqlProvider.getSupportTicketSummary(orgId),
      this.sqlProvider.getRunningShiftsSummary(orgId),
    ]);

    const dashboardData =
      (dashboard as { data?: Record<string, unknown> }).data ?? {};
    const aiData = (aiAssist as { data?: Record<string, unknown> }).data ?? {};

    const summary = buildAnalyticsSummary({
      dashboard: dashboardData,
      aiAssist: aiData,
      docBacklog,
      actionCenter,
      supportTickets,
      runningShifts,
    });

    return successResponse(summary, 'Analytics summary generated');
  }

  async chat(
    orgId: string,
    userId: string,
    dto: AiAnalyticsChatRequestDto,
    role?: string,
  ) {
    const conversationId = dto.conversation_id || 'default';
    const history = truncateAnalyticsConversationHistory(
      await this.sessionService.loadChatSession(orgId, userId, conversationId),
    );

    let agentResponse: AiAnalyticsAgentChatResponse;
    const socialResponse = this.buildSocialResponse(dto.message);
    if (socialResponse) {
      agentResponse = socialResponse;
    } else {
      try {
        // Minted after the interactive route guards have authorized this
        // user; the Python agent forwards it opaquely on tool calls.
        const principalToken = this.principalService.signAnalyticsPrincipal({
          userId,
          orgId,
          role,
          sessionId: conversationId,
        });
        agentResponse = await this.agentClient.chat({
          question: dto.message,
          org_id: orgId,
          user_id: userId,
          conversation_id: conversationId,
          conversation_history: history,
          role,
          principal_token: principalToken,
          appointment_scope: dto.appointment_scope,
          time_window: dto.time_window,
        });
      } catch (error) {
        const correlationId = randomUUID();
        this.logger.warn(
          `AI analytics agent unavailable, using data fallback [correlationId=${correlationId}]`,
          error instanceof Error ? error.stack : String(error),
        );
        agentResponse = await this.buildSafeFallback(
          orgId,
          dto.message,
          correlationId,
        );
      }
    }

    const normalized = this.normalizeAgentResponse(agentResponse);

    await this.sessionService.appendChatTurns(orgId, userId, conversationId, [
      { role: 'user', content: dto.message },
      {
        role: 'assistant',
        content: firstText(
          normalized.summary,
          normalized.answer,
          normalized.narrative,
        ),
      },
    ]);

    await this.sessionService.appendPageMessage(orgId, userId, conversationId, {
      id: `q-${Date.now()}`,
      role: 'user',
      question: dto.message,
      response: {},
      createdAt: new Date().toISOString(),
    });
    await this.sessionService.appendPageMessage(orgId, userId, conversationId, {
      id: `report-${Date.now()}`,
      role: 'assistant',
      question: dto.message,
      response: normalized,
      createdAt: new Date().toISOString(),
    });

    return successResponse(normalized, 'Analytics response generated');
  }

  async getSession(orgId: string, userId: string, conversationId?: string) {
    const convId = conversationId || 'default';
    const messages = await this.sessionService.loadPageContext(
      orgId,
      userId,
      convId,
    );
    return successResponse(
      { conversation_id: convId, messages },
      'Analytics session loaded',
    );
  }

  async clearSession(orgId: string, userId: string) {
    const deleted = await this.sessionService.clearUserSessions(orgId, userId);
    await this.agentClient.clearAgentSession(orgId, userId);
    return successResponse({ deleted }, 'Analytics session cleared');
  }

  listTools() {
    return successResponse(
      {
        tools: this.toolRegistry.listCatalog(),
        domains: this.toolRegistry.listDomains(),
      },
      'Analytics tool catalog',
    );
  }

  invokeTool(orgId: string, tool: string, args?: Record<string, unknown>) {
    return this.toolRegistry
      .invoke(orgId, tool, args ?? {})
      .then((result) => successResponse(result, `Tool '${tool}' completed`));
  }

  private normalizeAgentResponse(
    response: AiAnalyticsAgentChatResponse,
  ): Record<string, unknown> {
    const summary = firstText(response.summary, response.answer);
    const answer = firstText(response.answer, summary);
    const dataStatus =
      typeof response.data_status === 'string' && response.data_status
        ? response.data_status
        : response.partial
          ? 'partial'
          : 'complete';
    const isFallback = response.is_fallback === true;
    const dataAvailable =
      !isFallback &&
      response.data_available !== false &&
      dataStatus !== 'unavailable';
    // Risk alerts are suppressed when the numbers are fallback / missing so
    // the UI never raises an alarm on zero or placeholder data.
    const suppressRisk = !dataAvailable;
    return {
      headline: firstText(response.headline, 'Operations Analysis'),
      summary,
      answer,
      blocks: Array.isArray(response.blocks) ? response.blocks : [],
      analytics: response.analytics ?? {},
      impact_metrics: response.impact_metrics ?? [],
      findings: response.findings ?? [],
      drivers: response.drivers ?? [],
      risks: suppressRisk ? [] : (response.risks ?? []),
      recommendations: response.recommendations ?? [],
      opportunities: response.opportunities ?? [],
      business_impact: response.business_impact ?? null,
      supporting_metrics: response.supporting_metrics ?? {},
      risk_level: suppressRisk ? 'Low' : asRiskLevel(response.risk_level),
      risk_reason: suppressRisk ? '' : firstText(response.risk_reason),
      is_predictive_request: Boolean(response.is_predictive_request),
      predictive_notice: response.predictive_notice ?? null,
      tools_used: response.tools_used ?? [],
      data_status: dataStatus,
      is_fallback: isFallback,
      data_available: dataAvailable,
      correlation_id: asText(response.correlation_id) || null,
      partial: Boolean(response.partial),
      tools_failed:
        typeof response.tools_failed === 'number' ? response.tools_failed : 0,
      response_mode: response.response_mode ?? 'analytical',
      narrative: firstText(response.narrative, summary),
      visualizations: response.visualizations ?? [],
      tables: response.tables ?? [],
      metrics: response.metrics ?? [],
      insights: response.insights ?? [],
      follow_up_questions: response.follow_up_questions ?? [],
      deep_links: response.deep_links ?? [],
    };
  }

  private buildSocialResponse(
    message: string,
  ): AiAnalyticsAgentChatResponse | null {
    const q = message
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/, '');
    const hasOpsSignal =
      /\b(shift|visit|ticket|staff|dsp|client|billing|queue|alert|week|month|today|tomorrow|backlog|report|pending|hour|incident|certif|license)\b/.test(
        q,
      );
    if (hasOpsSignal) return null;

    const isThanks = /\b(thanks?|thank you|thankyou|thx|appreciate)\b/.test(q);
    const isHello =
      /^(hi|hello|hey|yo|howdy|good morning|good afternoon|good evening)\b/.test(
        q,
      ) || /\bhow are you\b/.test(q);
    const isBye = /^(bye|goodbye|see you|talk soon|later)\b/.test(q);
    const isHelp = /^(what can you do|what do you do|who are you|help)$/.test(
      q,
    );
    const isAck = /^(ok|okay|good|great|cool|nice|sure|yep|yes|no)$/.test(q);

    if (!isThanks && !isHello && !isBye && !isHelp && !isAck) return null;

    let headline = 'Got it';
    let narrative = "Let me know if you'd like an operations report.";
    if (isThanks) {
      headline = "You're welcome";
      narrative =
        'Glad that helped. Ask about shifts, staffing, documentation, or support tickets anytime.';
    } else if (isBye) {
      headline = 'Goodbye';
      narrative = 'Session saved. Come back anytime for an operations update.';
    } else if (isHelp || isHello) {
      headline = isHelp ? "Here's what I can help with" : 'Hello';
      narrative =
        "I can answer live questions about your agency's operations — shifts, staffing, documentation, billing, AI Assist, and support tickets.";
    } else if (isAck) {
      headline = 'What would you like to know?';
      narrative =
        'Ask a specific operations question — for example, shift status this week or open support tickets.';
    }

    return {
      headline,
      summary: narrative,
      answer: narrative,
      narrative,
      blocks: [],
      analytics: {},
      impact_metrics: [],
      findings: [],
      drivers: [],
      risks: [],
      recommendations: [],
      opportunities: [],
      supporting_metrics: {},
      risk_level: 'Low',
      risk_reason: '',
      is_predictive_request: false,
      tools_used: [],
      response_mode: 'conversational',
      follow_up_questions:
        isThanks || isBye
          ? []
          : ['What happened this week?', 'Show open support tickets'],
      deep_links: [],
    };
  }

  /**
   * Fallback used when the agent is unreachable. Never throws and never
   * exposes internal error details; the correlation id links the user-facing
   * response to the server-side log entry.
   */
  private async buildSafeFallback(
    orgId: string,
    message: string,
    correlationId: string,
  ): Promise<AiAnalyticsAgentChatResponse> {
    try {
      const fallback = await this.buildDataOnlyFallback(orgId, message);
      return { ...fallback, correlation_id: correlationId };
    } catch (error) {
      this.logger.error(
        `AI analytics data fallback failed [correlationId=${correlationId}]`,
        error instanceof Error ? error.stack : String(error),
      );
      return {
        headline: 'Report unavailable',
        summary: AI_ANALYTICS_USER_ERROR_MESSAGE,
        answer: AI_ANALYTICS_USER_ERROR_MESSAGE,
        narrative: AI_ANALYTICS_USER_ERROR_MESSAGE,
        blocks: [],
        risk_level: 'Low',
        risk_reason: '',
        tools_used: [],
        data_status: 'unavailable',
        is_fallback: true,
        data_available: false,
        partial: true,
        response_mode: 'factual',
        follow_up_questions: [],
        deep_links: [],
        correlation_id: correlationId,
      };
    }
  }

  private async buildDataOnlyFallback(
    orgId: string,
    message: string,
  ): Promise<AiAnalyticsAgentChatResponse> {
    const q = message.toLowerCase();
    const [dashboardRes, aiAssistRes] = await Promise.all([
      this.dashboardService.getStats(orgId),
      this.aiAssistService.getStats(orgId),
    ]);
    const dashboard =
      (dashboardRes as { data?: Record<string, unknown> }).data ?? {};
    const aiAssist =
      (aiAssistRes as { data?: Record<string, unknown> }).data ?? {};

    const blocks = [
      {
        type: 'metric_grid',
        title: 'Operations Snapshot',
        items: [
          { label: 'Active DSPs', value: asMetricValue(dashboard.activeDSPs) },
          {
            label: 'Active Clients',
            value: asMetricValue(dashboard.activeClients),
          },
          { label: 'AI Queue', value: asMetricValue(aiAssist.queueSize) },
          {
            label: 'Open Incidents',
            value: asMetricValue(aiAssist.openIncidents),
          },
        ],
      },
    ];

    let narrative =
      'The full analysis is temporarily unavailable. ' +
      'Here is a quick summary of the latest numbers. ' +
      `Active DSPs on shift: ${countOf(dashboard.activeDSPs)}. ` +
      `Active clients: ${countOf(dashboard.activeClients)}. ` +
      `AI Assist queue: ${countOf(aiAssist.queueSize)}. ` +
      'Please try again in a moment.';

    if (q.includes('pending') || q.includes('hours')) {
      const end = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 30 * 86400000)
        .toISOString()
        .slice(0, 10);
      const pending = await this.visitService.getPendingHoursReport(
        orgId,
        start,
        end,
      );
      const pendingData =
        (pending as { data?: Record<string, unknown> }).data ?? {};
      narrative += ` Pending hours (30d): ${countOf(pendingData.totalPendingHours)}.`;
    }

    return {
      headline: 'Quick Summary',
      summary: narrative,
      answer: narrative,
      narrative,
      blocks,
      analytics: { dashboard, ai_assist: aiAssist },
      impact_metrics: [],
      findings: [],
      drivers: [],
      risks: [],
      recommendations: [],
      opportunities: [],
      supporting_metrics: {},
      risk_level: 'Low',
      risk_reason: '',
      is_predictive_request: false,
      tools_used: ['fallback:sql'],
      data_status: 'unavailable',
      is_fallback: true,
      data_available: false,
      partial: true,
      tools_failed: 0,
      response_mode: 'factual',
      deep_links: [],
    };
  }
}
