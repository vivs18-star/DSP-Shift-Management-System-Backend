import { AiAnalyticsLookupProvider } from '../../ai-analytics-lookup.provider';
import type { ToolDefinition } from '../types';
import { str } from '../phi';

export function createLookupToolDefinitions(
  lookupProvider: AiAnalyticsLookupProvider,
): ToolDefinition[] {
  return [
    {
      name: 'search_clients',
      domain: 'clients',
      description: 'Search clients by name (PHI-minimized results)',
      handler: async (orgId, args) => {
        const data = await lookupProvider.searchClients(
          orgId,
          str(args.query),
          args.limit,
        );
        return { tool: 'search_clients', ...data };
      },
    },
    {
      name: 'get_client_summary',
      domain: 'clients',
      description: 'Safe client summary by client_id',
      handler: async (orgId, args) => {
        const clientId = str(args.client_id || args.id);
        if (!clientId) {
          return { tool: 'get_client_summary', error: 'client_id required' };
        }
        const summary = await lookupProvider.getClientSummary(orgId, clientId);
        return { tool: 'get_client_summary', client: summary };
      },
    },
    {
      name: 'search_dsps',
      domain: 'workforce',
      description: 'Search DSPs by name or email',
      handler: async (orgId, args) => {
        const data = await lookupProvider.searchDsps(
          orgId,
          str(args.query),
          args.limit,
        );
        return { tool: 'search_dsps', ...data };
      },
    },
    {
      name: 'get_dsp_summary',
      domain: 'workforce',
      description: 'DSP profile summary by dsp_id',
      handler: async (orgId, args) => {
        const dspId = str(args.dsp_id || args.id);
        if (!dspId) {
          return { tool: 'get_dsp_summary', error: 'dsp_id required' };
        }
        const summary = await lookupProvider.getDspSummary(orgId, dspId);
        return { tool: 'get_dsp_summary', dsp: summary };
      },
    },
    {
      name: 'search_visits',
      domain: 'visits',
      description:
        'Search shifts/visits by client/DSP name, service type, or filters (status, client_id, dsp_id)',
      handler: async (orgId, args) => {
        const data = await lookupProvider.searchVisits(orgId, args);
        return { tool: 'search_visits', ...data };
      },
    },
    {
      name: 'get_visit_summary',
      domain: 'visits',
      description: 'Safe visit/shift detail by visit_id',
      handler: async (orgId, args) => {
        const visitId = str(args.visit_id || args.id);
        if (!visitId) {
          return { tool: 'get_visit_summary', error: 'visit_id required' };
        }
        const summary = await lookupProvider.getVisitSummary(orgId, visitId);
        return { tool: 'get_visit_summary', visit: summary };
      },
    },
    {
      name: 'search_action_items',
      domain: 'action_center',
      description: 'Search open action items/alerts by title or linked names',
      handler: async (orgId, args) => {
        const data = await lookupProvider.searchActionItems(orgId, args);
        return { tool: 'search_action_items', ...data };
      },
    },
    {
      name: 'get_action_item_detail',
      domain: 'action_center',
      description: 'Action item detail by action_item_id',
      handler: async (orgId, args) => {
        const id = str(args.action_item_id || args.id);
        if (!id) {
          return { tool: 'get_action_item_detail', error: 'action_item_id required' };
        }
        const detail = await lookupProvider.getActionItemDetail(orgId, id);
        return { tool: 'get_action_item_detail', action_item: detail };
      },
    },
    {
      name: 'search_support_tickets',
      domain: 'support',
      description: 'Search support tickets by ticket number or subject',
      handler: async (orgId, args) => {
        const data = await lookupProvider.searchSupportTickets(orgId, args);
        return { tool: 'search_support_tickets', ...data };
      },
    },
    {
      name: 'get_support_ticket_detail',
      domain: 'support',
      description: 'Support ticket detail by ticket_id',
      handler: async (orgId, args) => {
        const id = str(args.ticket_id || args.id);
        if (!id) {
          return { tool: 'get_support_ticket_detail', error: 'ticket_id required' };
        }
        const detail = await lookupProvider.getSupportTicketDetail(orgId, id);
        return { tool: 'get_support_ticket_detail', ticket: detail };
      },
    },
  ];
}
