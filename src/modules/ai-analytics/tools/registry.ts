import { randomUUID } from 'crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DashboardService } from '@modules/dashboard/dashboard.service';
import { AiAssistService } from '@modules/ai-assist/ai-assist.service';
import { VisitService } from '@modules/visit/visit.service';
import { AiAnalyticsSqlProvider } from '../ai-analytics-sql.provider';
import { AiAnalyticsLookupProvider } from '../ai-analytics-lookup.provider';
import { createDashboardToolDefinitions } from './domains/dashboard.tools';
import { createLookupToolDefinitions } from './domains/lookups.tools';
import { createOperationsToolDefinitions } from './domains/operations.tools';
import { createPredictionsToolDefinitions } from './domains/predictions.tools';
import { stripSensitiveToolFields } from './phi';
import type { ToolDefinition, ToolInvokeResult } from './types';

export const TOOL_FAILURE_MESSAGE =
  "We couldn't load this data right now. Please try again.";

@Injectable()
export class AiAnalyticsToolRegistry {
  private readonly logger = new Logger(AiAnalyticsToolRegistry.name);
  private readonly tools: Map<string, ToolDefinition>;

  constructor(
    dashboardService: DashboardService,
    aiAssistService: AiAssistService,
    visitService: VisitService,
    sqlProvider: AiAnalyticsSqlProvider,
    lookupProvider: AiAnalyticsLookupProvider,
  ) {
    const definitions = [
      ...createDashboardToolDefinitions({
        dashboardService,
        aiAssistService,
        visitService,
      }),
      ...createOperationsToolDefinitions(sqlProvider),
      ...createLookupToolDefinitions(lookupProvider),
      ...createPredictionsToolDefinitions(sqlProvider),
    ];
    this.tools = new Map(definitions.map((tool) => [tool.name, tool]));
  }

  listCatalog(): Array<{ name: string; domain: string; description: string }> {
    return [...this.tools.values()].map(({ name, domain, description }) => ({
      name,
      domain,
      description,
    }));
  }

  listDomains(): string[] {
    return [...new Set([...this.tools.values()].map((t) => t.domain))];
  }

  async invoke(
    orgId: string,
    toolName: string,
    args: Record<string, unknown> = {},
  ): Promise<ToolInvokeResult> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new NotFoundException(`Unknown analytics tool: ${toolName}`);
    }
    try {
      const result = await tool.handler(orgId, args);
      return stripSensitiveToolFields(result) as ToolInvokeResult;
    } catch (error) {
      // Never surface internal details (SQL, stack, hostnames) to the
      // agent or the end user; log them with a correlation id instead.
      const correlationId = randomUUID();
      this.logger.error(
        `Analytics tool '${toolName}' failed [correlationId=${correlationId}]`,
        error instanceof Error ? error.stack : String(error),
      );
      return {
        tool: toolName,
        error: TOOL_FAILURE_MESSAGE,
        correlation_id: correlationId,
        data_available: false,
      };
    }
  }
}
