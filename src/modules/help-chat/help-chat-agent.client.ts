import { Logger } from '@nestjs/common';
import { HELP_CHAT_FALLBACK_ANSWER } from './constants/help-chat.constants';

export type HelpChatAgentMessageHistoryItem = {
  role: string;
  content: string;
};

export type HelpChatSupportTicket = {
  localId: string;
  ticketNumber: string;
  referenceId: string;
  status: string;
  routedTeam: string;
  issueCategory: string;
};

export type HelpChatAgentRequest = {
  message: string;
  sessionId: string;
  userRole: string;
  orgId: string;
  userId: string;
  confirm?: boolean;
  escalate?: boolean;
  messageHistory?: HelpChatAgentMessageHistoryItem[];
};

export type HelpChatAgentResponse = {
  agent: string | null;
  answer: string;
  escalated: boolean;
  supportTicket: HelpChatSupportTicket | null;
  requiresConfirmation: boolean | null;
  sessionId: string | null;
  providerRequestId: string | null;
  grounded: boolean;
  fallbackReason: string | null;
  toolsUsed: string[] | null;
};

type RawAgentResponse = {
  agent?: string;
  answer?: string;
  tools_used?: unknown[];
  requires_confirmation?: boolean;
  pending_action?: Record<string, unknown>;
  session_id?: string;
  input_tokens?: number;
  output_tokens?: number;
  escalated?: boolean;
  support_ticket?: {
    local_id?: unknown;
    ticket_number?: unknown;
    reference_id?: unknown;
    status?: unknown;
    routed_team?: unknown;
    issue_category?: unknown;
  } | null;
};

export class HelpChatAgentClient {
  private readonly logger = new Logger(HelpChatAgentClient.name);

  private resolveAgentUrl(): string | null {
    const explicit = process.env.HELP_CHAT_AGENT_URL?.trim();
    if (explicit) {
      return explicit;
    }

    const base = process.env.SHIFT_SUMMARY_URL?.trim();
    if (!base) {
      return null;
    }

    return `${base.replace(/\/$/, '')}/api/v1/agent/chat`;
  }

  private resolveApiKey(): string | null {
    const helpChatKey = process.env.HELP_CHAT_API_KEY?.trim();
    if (helpChatKey) {
      return helpChatKey;
    }

    const shiftSummaryKey = process.env.SHIFT_SUMMARY_API_KEY?.trim();
    if (shiftSummaryKey) {
      return shiftSummaryKey;
    }

    return null;
  }

  private normalizeToolsUsed(value: unknown): string[] | null {
    if (!Array.isArray(value)) {
      return null;
    }

    const tools = value.filter(
      (item): item is string => typeof item === 'string',
    );
    return tools.length > 0 ? tools : null;
  }

  private normalizeSupportTicket(
    value: RawAgentResponse['support_ticket'],
  ): HelpChatSupportTicket | null {
    if (
      !value ||
      typeof value.local_id !== 'string' ||
      typeof value.ticket_number !== 'string'
    ) {
      return null;
    }

    return {
      localId: value.local_id,
      ticketNumber: value.ticket_number,
      referenceId:
        typeof value.reference_id === 'string'
          ? value.reference_id
          : value.ticket_number,
      status: typeof value.status === 'string' ? value.status : 'OPEN',
      routedTeam:
        typeof value.routed_team === 'string' ? value.routed_team : 'SUPPORT',
      issueCategory:
        typeof value.issue_category === 'string'
          ? value.issue_category
          : 'GENERAL_SUPPORT',
    };
  }

  private buildHeaders(
    request: HelpChatAgentRequest,
  ): Record<string, string> | null {
    const apiKey = this.resolveApiKey();
    if (!apiKey) {
      this.logger.warn(
        'Help chat agent API key is not configured (HELP_CHAT_API_KEY, or SHIFT_SUMMARY_API_KEY).',
      );
      return null;
    }

    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-API-Key': apiKey,
      'X-Org-Id': request.orgId,
      'X-Caller-User-Id': request.userId,
    };
  }

  async ask(request: HelpChatAgentRequest): Promise<HelpChatAgentResponse> {
    const url = this.resolveAgentUrl();
    if (!url) {
      return {
        agent: null,
        answer: HELP_CHAT_FALLBACK_ANSWER,
        escalated: false,
        supportTicket: null,
        requiresConfirmation: null,
        sessionId: request.sessionId,
        providerRequestId: null,
        grounded: false,
        fallbackReason: 'agent_unavailable',
        toolsUsed: null,
      };
    }

    const headers = this.buildHeaders(request);
    if (!headers) {
      return {
        agent: null,
        answer: HELP_CHAT_FALLBACK_ANSWER,
        escalated: false,
        supportTicket: null,
        requiresConfirmation: null,
        sessionId: request.sessionId,
        providerRequestId: null,
        grounded: false,
        fallbackReason: 'agent_auth_missing',
        toolsUsed: null,
      };
    }

    const controller = new AbortController();
    const timeoutMs = Number(process.env.HELP_CHAT_AGENT_TIMEOUT_MS ?? 30000);
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: request.message,
          session_id: request.sessionId,
          user_role: request.userRole.toLowerCase(),
          confirm: request.confirm ?? false,
          escalate: request.escalate ?? false,
          message_history: request.messageHistory ?? [],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let errorDetail = '';
        try {
          errorDetail = await response.text();
        } catch {
          errorDetail = '';
        }
        this.logger.warn(
          `Help chat agent failed for session ${request.sessionId}: HTTP ${response.status}${errorDetail ? ` — ${errorDetail}` : ''}`,
        );
        return {
          agent: null,
          answer: HELP_CHAT_FALLBACK_ANSWER,
          escalated: false,
          supportTicket: null,
          requiresConfirmation: null,
          sessionId: request.sessionId,
          providerRequestId: null,
          grounded: false,
          fallbackReason: 'agent_http_error',
          toolsUsed: null,
        };
      }

      const body = (await response.json()) as RawAgentResponse;
      const answer = typeof body.answer === 'string' ? body.answer.trim() : '';
      const toolsUsed = this.normalizeToolsUsed(body.tools_used);
      const supportTicket = this.normalizeSupportTicket(body.support_ticket);

      if (!answer) {
        return {
          agent: typeof body.agent === 'string' ? body.agent : null,
          answer: HELP_CHAT_FALLBACK_ANSWER,
          escalated: body.escalated === true,
          supportTicket,
          requiresConfirmation: body.requires_confirmation ?? null,
          sessionId: body.session_id ?? request.sessionId,
          providerRequestId: body.session_id ?? null,
          grounded: false,
          fallbackReason: 'empty_answer',
          toolsUsed,
        };
      }

      return {
        agent: typeof body.agent === 'string' ? body.agent : null,
        answer,
        escalated: body.escalated === true,
        supportTicket,
        requiresConfirmation: body.requires_confirmation ?? null,
        sessionId: body.session_id ?? request.sessionId,
        providerRequestId: body.session_id ?? null,
        grounded: true,
        fallbackReason: null,
        toolsUsed,
      };
    } catch (error) {
      this.logger.warn(
        `Help chat agent request failed for session ${request.sessionId}: ${error}`,
      );
      return {
        agent: null,
        answer: HELP_CHAT_FALLBACK_ANSWER,
        escalated: false,
        supportTicket: null,
        requiresConfirmation: null,
        sessionId: request.sessionId,
        providerRequestId: null,
        grounded: false,
        fallbackReason:
          error instanceof Error && error.name === 'AbortError'
            ? 'agent_timeout'
            : 'agent_unavailable',
        toolsUsed: null,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
