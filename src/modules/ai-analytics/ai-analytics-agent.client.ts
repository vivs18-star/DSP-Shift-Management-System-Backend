import {
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_ANALYTICS_TIMEOUT_MS } from './ai-analytics.constants';
import type { AiAnalyticsChatMessageDto } from './dto/chat.dto';

export type AiAnalyticsAgentChatRequest = {
  question: string;
  org_id: string;
  user_id: string;
  conversation_id?: string;
  conversation_history?: AiAnalyticsChatMessageDto[];
  role?: string;
  /** Signed principal for this turn; forwarded opaquely by the agent. */
  principal_token?: string | null;
  appointment_scope?: string;
  time_window?: string;
};

export type AiAnalyticsAgentChatResponse = Record<string, unknown>;

@Injectable()
export class AiAnalyticsAgentClient {
  private readonly logger = new Logger(AiAnalyticsAgentClient.name);

  constructor(private readonly configService: ConfigService) {}

  private get baseUrl(): string {
    return (
      this.configService.get<string>('shiftSummary.baseUrl') ||
      'http://localhost:8000'
    );
  }

  private get apiKey(): string {
    return this.configService.get<string>('shiftSummary.apiKey') || '';
  }

  async chat(
    payload: AiAnalyticsAgentChatRequest,
  ): Promise<AiAnalyticsAgentChatResponse> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/api/analytics/chat`;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      AI_ANALYTICS_TIMEOUT_MS,
    );

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-API-Key': this.apiKey,
        'X-Org-Id': payload.org_id,
        'X-Caller-User-Id': payload.user_id,
      };
      if (payload.principal_token) {
        headers['X-AI-Server-Principal'] = payload.principal_token;
      }
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          question: payload.question,
          org_id: payload.org_id,
          user_id: payload.user_id,
          tenant_id: payload.org_id,
          conversation_id: payload.conversation_id,
          conversation_history: payload.conversation_history,
          role: payload.role,
          principal_token: payload.principal_token ?? undefined,
          appointment_scope: payload.appointment_scope ?? undefined,
          time_window: payload.time_window ?? undefined,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        this.logger.warn(
          'AI analytics agent returned %s: %s',
          response.status,
          text.slice(0, 200),
        );
        throw new ServiceUnavailableException(
          'AI analytics service is unavailable',
        );
      }

      return (await response.json()) as AiAnalyticsAgentChatResponse;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new GatewayTimeoutException('AI analytics request timed out');
      }
      this.logger.error('AI analytics agent request failed', error);
      throw new ServiceUnavailableException(
        'AI analytics service is unavailable',
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async clearAgentSession(orgId: string, userId: string): Promise<void> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/api/analytics/session?org_id=${encodeURIComponent(orgId)}&user_id=${encodeURIComponent(userId)}`;
    try {
      await fetch(url, {
        method: 'DELETE',
        headers: { 'X-API-Key': this.apiKey },
      });
    } catch (error) {
      this.logger.warn('Failed to clear AI analytics agent session', error);
    }
  }
}
