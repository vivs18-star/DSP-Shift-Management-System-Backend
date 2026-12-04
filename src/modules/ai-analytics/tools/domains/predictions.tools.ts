import { AiAnalyticsSqlProvider } from '../../ai-analytics-sql.provider';
import type { ToolDefinition } from '../types';

export function createPredictionsToolDefinitions(
  sqlProvider: AiAnalyticsSqlProvider,
): ToolDefinition[] {
  return [
    {
      name: 'get_documentation_risk',
      domain: 'predictions',
      description:
        'Rule-based risk: running or recently ended shifts with incomplete documentation',
      handler: async (orgId, args) => {
        const data = await sqlProvider.getDocumentationRisk(orgId, args.limit);
        return {
          tool: 'get_documentation_risk',
          is_predictive: true,
          predictive_method: 'rule_based',
          ...data,
        };
      },
    },
    {
      name: 'get_pending_hours_trend',
      domain: 'predictions',
      description:
        'Rule-based trend: pending-hours-related shifts over the last 4 weeks',
      handler: async (orgId) => {
        const data = await sqlProvider.getPendingHoursTrend(orgId);
        return {
          tool: 'get_pending_hours_trend',
          is_predictive: true,
          predictive_method: 'historical_pattern',
          ...data,
        };
      },
    },
    {
      name: 'get_ai_incident_risk',
      domain: 'predictions',
      description:
        'Rule-based risk: open AI incident alerts and aging unresolved items',
      handler: async (orgId) => {
        const data = await sqlProvider.getAiIncidentRisk(orgId);
        return {
          tool: 'get_ai_incident_risk',
          is_predictive: true,
          predictive_method: 'rule_based',
          ...data,
        };
      },
    },
  ];
}
