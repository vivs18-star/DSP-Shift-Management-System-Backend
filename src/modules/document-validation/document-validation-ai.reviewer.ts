import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DOCUMENT_VALIDATION_DEFAULTS,
  DocumentValidationVerdict,
} from './document-validation.types';

export interface AiCategoryReviewInput {
  category: string;
  originalFilename: string;
  mimeType: string | null;
  tags: string[];
  botVerdict: DocumentValidationVerdict;
  botReason: string;
}

export interface AiCategoryReviewResult {
  verdict: DocumentValidationVerdict;
  reason: string;
}

export interface DocumentValidationAiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

const SYSTEM_PROMPT = [
  'You audit an automated bot that checks whether uploaded documents were filed under the right category.',
  'You get the category a file was uploaded as, the file metadata, and the bot verdict.',
  'Decide yourself whether the file belongs in that category.',
  'Answer MATCH when it plausibly belongs, MISMATCH when it clearly belongs to a different category,',
  'and UNCERTAIN when the metadata does not show either way.',
  'Reply with JSON only: {"verdict":"MATCH|MISMATCH|UNCERTAIN","reason":"one short sentence"}.',
].join(' ');

const VERDICTS = new Set<string>(Object.values(DocumentValidationVerdict));

/** Reads the model's reply; tolerates code fences and text around the JSON. */
export function parseAiCategoryReview(content: string): AiCategoryReviewResult {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error('AI reply did not contain JSON');
  }
  const parsed = JSON.parse(match[0]) as {
    verdict?: unknown;
    reason?: unknown;
  };
  const verdict =
    typeof parsed.verdict === 'string'
      ? parsed.verdict.trim().toUpperCase()
      : '';
  if (!VERDICTS.has(verdict)) {
    throw new Error(
      `AI reply had an unknown verdict: ${String(parsed.verdict)}`,
    );
  }
  const reason =
    typeof parsed.reason === 'string' && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 1000)
      : 'No reason given.';
  return { verdict: verdict as DocumentValidationVerdict, reason };
}

/**
 * Second opinion on the bot's verdicts from an OpenAI-compatible chat
 * completions API. Optional: without an API key the monthly audit is skipped.
 */
@Injectable()
export class DocumentValidationAiReviewer {
  private readonly logger = new Logger(DocumentValidationAiReviewer.name);

  constructor(private readonly configService: ConfigService) {}

  private get config(): DocumentValidationAiConfig {
    const raw =
      this.configService.get<Partial<DocumentValidationAiConfig>>(
        'documentValidation.ai',
      ) ?? {};
    return {
      apiKey: raw.apiKey ?? '',
      baseUrl: raw.baseUrl || 'https://api.openai.com/v1',
      model: raw.model || DOCUMENT_VALIDATION_DEFAULTS.AI_MODEL,
      timeoutMs: raw.timeoutMs || DOCUMENT_VALIDATION_DEFAULTS.AI_TIMEOUT_MS,
    };
  }

  isConfigured(): boolean {
    return Boolean(this.config.apiKey.trim());
  }

  async review(input: AiCategoryReviewInput): Promise<AiCategoryReviewResult> {
    const { apiKey, baseUrl, model, timeoutMs } = this.config;
    if (!apiKey.trim()) {
      throw new Error('Document validation AI provider is not configured');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(
        `${baseUrl.replace(/\/+$/, '')}/chat/completions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              {
                role: 'user',
                content: JSON.stringify({
                  uploadedCategory: input.category,
                  filename: input.originalFilename,
                  mimeType: input.mimeType,
                  tags: input.tags,
                  botVerdict: input.botVerdict,
                  botReason: input.botReason,
                }),
              },
            ],
          }),
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        this.logger.warn(`AI category review failed: ${response.status}`);
        throw new Error(`AI provider responded with ${response.status}`);
      }

      const body = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = body.choices?.[0]?.message?.content ?? '';
      return parseAiCategoryReview(content);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('AI provider timed out');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
