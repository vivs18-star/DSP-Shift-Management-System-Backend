import {
  BadGatewayException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  resolveClientDocumentAiConfig,
  type ClientDocumentAiConfig,
} from '@config/ai.config';

export const CLIENT_DOCUMENT_AI_ERROR_CODES = {
  UNCONFIGURED: 'CLIENT_DOC_AI_UNCONFIGURED',
  TIMEOUT: 'CLIENT_DOC_AI_TIMEOUT',
  UNAVAILABLE: 'CLIENT_DOC_AI_UNAVAILABLE',
  INVALID_RESPONSE: 'CLIENT_DOC_AI_INVALID_RESPONSE',
  UNREADABLE: 'CLIENT_DOC_UNREADABLE',
  UNSUPPORTED: 'CLIENT_DOC_UNSUPPORTED',
} as const;

export type ClientDocumentAiInput =
  | { kind: 'text'; text: string }
  | { kind: 'image'; mimeType: string; base64: string };

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
}

/**
 * Minimal OpenAI-compatible chat-completions client used for document →
 * client prefill. Never logs request or response bodies (they contain PHI).
 */
@Injectable()
export class ClientDocumentAiClient {
  private readonly logger = new Logger(ClientDocumentAiClient.name);

  constructor(private readonly configService: ConfigService) {}

  getConfig(): ClientDocumentAiConfig {
    return (
      this.configService.get<ClientDocumentAiConfig>('clientDocumentAi') ??
      resolveClientDocumentAiConfig()
    );
  }

  /** Throws a clear 503 when extraction cannot run; returns the config. */
  assertConfigured(): ClientDocumentAiConfig {
    const config = this.getConfig();
    if (!config.configured) {
      const reason = config.unavailableReason ?? '';
      throw new ServiceUnavailableException({
        code: CLIENT_DOCUMENT_AI_ERROR_CODES.UNCONFIGURED,
        message: `Document extraction is unavailable. ${reason}`.trim(),
      });
    }
    return config;
  }

  async complete(
    systemPrompt: string,
    input: ClientDocumentAiInput,
  ): Promise<string> {
    const config = this.assertConfigured();

    const userContent =
      input.kind === 'text'
        ? `Document text:\n"""\n${input.text}\n"""`
        : [
            {
              type: 'text',
              text: 'Extract the client details from this document image.',
            },
            {
              type: 'image_url',
              image_url: {
                url: `data:${input.mimeType};base64,${input.base64}`,
              },
            },
          ];

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.apiKey) {
      headers.Authorization = `Bearer ${config.apiKey}`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent },
          ],
        }),
      });

      if (!response.ok) {
        // Status only — the body may echo document content.
        this.logger.warn(
          `Client document AI request failed with status ${response.status}`,
        );
        throw new BadGatewayException({
          code: CLIENT_DOCUMENT_AI_ERROR_CODES.UNAVAILABLE,
          message:
            response.status === 401 || response.status === 403
              ? 'AI service authentication failed.'
              : 'AI service request failed.',
        });
      }

      const data = (await response.json()) as ChatCompletionResponse;
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new BadGatewayException({
          code: CLIENT_DOCUMENT_AI_ERROR_CODES.INVALID_RESPONSE,
          message: 'AI service returned an empty response.',
        });
      }
      return content;
    } catch (error) {
      if (
        error instanceof BadGatewayException ||
        error instanceof ServiceUnavailableException
      ) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new GatewayTimeoutException({
          code: CLIENT_DOCUMENT_AI_ERROR_CODES.TIMEOUT,
          message: 'AI service request timed out.',
        });
      }
      this.logger.warn(
        `Client document AI request error: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      throw new BadGatewayException({
        code: CLIENT_DOCUMENT_AI_ERROR_CODES.UNAVAILABLE,
        message: 'AI service unavailable.',
      });
    } finally {
      clearTimeout(timeout);
    }
  }
}
