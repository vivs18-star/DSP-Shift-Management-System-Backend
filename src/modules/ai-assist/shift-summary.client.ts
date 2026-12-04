import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AiAssistShiftSummaryResponse,
  BlurBlankDetectResponse,
  IncidentDetectResponse,
  RephraseTextResponse,
  ShiftNoteGenerateMode,
  ShiftNoteGenerateResponse,
  CarePlanValidationResponse,
  ClientChecklistGenerateRequestBody,
  ClientChecklistGenerateResponse,
  ClientNoteSummaryRequestBody,
  ClientNoteSummaryResponse,
  EmergencyPlanMatchRequestBody,
  EmergencyPlanMatchResponse,
  HealthResponse,
  ShiftFormDefinition,
  ShiftFormExtractionResponse,
  ShiftSummaryRequestContext,
} from './shift-summary.types';

const CLIENT_NOTE_SUMMARY_TIMEOUT_MS = 120_000;
const CLIENT_CHECKLIST_TIMEOUT_MS = 120_000;
const SHIFT_FORM_EXTRACTION_TIMEOUT_MS = 120_000;

@Injectable()
export class ShiftSummaryClient {
  private readonly logger = new Logger(ShiftSummaryClient.name);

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

  private get requireOrgId(): boolean {
    return (
      this.configService.get<boolean>('shiftSummary.requireOrgId') === true
    );
  }

  private get timeoutMs(): number {
    return this.configService.get<number>('shiftSummary.timeoutMs') || 30000;
  }

  private buildHeaders(
    ctx: ShiftSummaryRequestContext,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-API-Key': this.apiKey,
    };
    if (this.requireOrgId || ctx.orgId) {
      headers['X-Org-Id'] = ctx.orgId;
    }
    if (ctx.userId) {
      headers['X-Caller-User-Id'] = ctx.userId;
    }
    return headers;
  }

  private async request<T>(
    path: string,
    init: RequestInit,
    ctx: ShiftSummaryRequestContext,
    timeoutMs?: number,
  ): Promise<{ data: T; requestId: string | null }> {
    const url = `${this.baseUrl.replace(/\/$/, '')}${path}`;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      timeoutMs ?? this.timeoutMs,
    );

    try {
      const headers: Record<string, string> = {
        ...this.buildHeaders(ctx),
        ...(init.headers as Record<string, string> | undefined),
      };
      if (init.body instanceof FormData) {
        delete headers['Content-Type'];
      }

      const response = await fetch(url, {
        ...init,
        headers,
        signal: controller.signal,
      });

      const requestId = response.headers.get('X-Request-ID');

      if (!response.ok) {
        const body = await response.text();
        this.logger.warn(
          `Shift summary API ${path} failed: ${response.status} ${body}`,
        );
        const parsedDetail = this.parseErrorDetail(body);
        if (response.status === 404) {
          throw new NotFoundException(
            parsedDetail || 'Shift not found in AI service',
          );
        }
        if (response.status === 400 || response.status === 422) {
          throw new BadRequestException(
            parsedDetail || 'AI service rejected the request',
          );
        }
        if (response.status === 415) {
          throw new BadRequestException(
            parsedDetail || 'Only PDF files are supported.',
          );
        }
        if (response.status === 401 || response.status === 403) {
          throw new BadGatewayException('AI service authentication failed');
        }
        throw new BadGatewayException(
          parsedDetail || 'AI service request failed',
        );
      }

      const data = (await response.json()) as T;
      return { data, requestId };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadGatewayException ||
        error instanceof BadRequestException ||
        error instanceof GatewayTimeoutException
      ) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new GatewayTimeoutException('AI service request timed out');
      }
      this.logger.error(`Shift summary API ${path} error`, error);
      throw new BadGatewayException('AI service unavailable');
    } finally {
      clearTimeout(timeout);
    }
  }

  private parseErrorDetail(body: string): string | null {
    try {
      const parsed = JSON.parse(body) as { detail?: unknown };
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
    } catch {
      /* keep default */
    }
    return null;
  }

  async health(): Promise<HealthResponse> {
    const { data } = await this.request<HealthResponse>(
      '/api/v1/health',
      { method: 'GET' },
      { orgId: '' },
    );
    return data;
  }

  async summarizeClientNotes(
    body: ClientNoteSummaryRequestBody,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{ data: ClientNoteSummaryResponse; requestId: string | null }> {
    return this.request<ClientNoteSummaryResponse>(
      '/api/v1/client-notes/summarize',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      ctx,
      CLIENT_NOTE_SUMMARY_TIMEOUT_MS,
    );
  }

  async validateCarePlan(
    shiftId: string,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{
    data: CarePlanValidationResponse;
    requestId: string | null;
  }> {
    return this.request<CarePlanValidationResponse>(
      '/api/v1/care-plan/validate',
      {
        method: 'POST',
        body: JSON.stringify({ shift_id: shiftId }),
      },
      ctx,
    );
  }

  async generateAiAssistShiftSummary(
    shiftId: string,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{
    data: AiAssistShiftSummaryResponse;
    requestId: string | null;
  }> {
    return this.request<AiAssistShiftSummaryResponse>(
      '/api/v1/ai-assist/shift-summary',
      {
        method: 'POST',
        body: JSON.stringify({ shift_id: shiftId }),
      },
      ctx,
    );
  }

  async blurBlankDetect(
    imageBase64: string,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{ data: BlurBlankDetectResponse; requestId: string | null }> {
    return this.request<BlurBlankDetectResponse>(
      '/api/v1/image/blur-blank-detect',
      {
        method: 'POST',
        body: JSON.stringify({ image_base64: imageBase64 }),
      },
      ctx,
    );
  }

  async rephraseText(
    text: string,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{ data: RephraseTextResponse; requestId: string | null }> {
    return this.request<RephraseTextResponse>(
      '/api/v1/text/rephrase',
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
      ctx,
    );
  }

  async generateShiftNote(
    shiftId: string,
    ctx: ShiftSummaryRequestContext,
    options?: { mode?: ShiftNoteGenerateMode; existingNotes?: string },
  ): Promise<{ data: ShiftNoteGenerateResponse; requestId: string | null }> {
    return this.request<ShiftNoteGenerateResponse>(
      '/api/v1/shift-notes/generate',
      {
        method: 'POST',
        body: JSON.stringify({
          shift_id: shiftId,
          mode: options?.mode ?? 'rewrite',
          existing_notes: options?.existingNotes ?? null,
        }),
      },
      ctx,
    );
  }

  async matchEmergencyPlan(
    body: EmergencyPlanMatchRequestBody,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{ data: EmergencyPlanMatchResponse; requestId: string | null }> {
    return this.request<EmergencyPlanMatchResponse>(
      '/api/v1/emergency-plans/match',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      ctx,
    );
  }

  async detectIncident(
    shiftId: string,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{ data: IncidentDetectResponse; requestId: string | null }> {
    return this.request<IncidentDetectResponse>(
      '/api/v1/incident/detect',
      {
        method: 'POST',
        body: JSON.stringify({ shift_id: shiftId }),
      },
      ctx,
    );
  }

  async generateClientChecklistFromDocuments(
    body: ClientChecklistGenerateRequestBody,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{
    data: ClientChecklistGenerateResponse;
    requestId: string | null;
  }> {
    return this.request<ClientChecklistGenerateResponse>(
      '/api/v1/client-checklist/generate-from-documents',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      ctx,
      CLIENT_CHECKLIST_TIMEOUT_MS,
    );
  }

  async extractShiftForm(
    pdfBuffer: Buffer,
    filename: string,
    definition: ShiftFormDefinition,
    ctx: ShiftSummaryRequestContext,
  ): Promise<{ data: ShiftFormExtractionResponse; requestId: string | null }> {
    const form = new FormData();
    form.append(
      'file',
      new Blob([Uint8Array.from(pdfBuffer)], { type: 'application/pdf' }),
      filename,
    );
    form.append('definition', JSON.stringify(definition));

    const headers: Record<string, string> = {
      'X-API-Key': this.apiKey,
    };
    if (this.requireOrgId || ctx.orgId) {
      headers['X-Org-Id'] = ctx.orgId;
    }
    if (ctx.userId) {
      headers['X-Caller-User-Id'] = ctx.userId;
    }

    return this.request<ShiftFormExtractionResponse>(
      '/api/v1/shift-forms/extract',
      {
        method: 'POST',
        body: form,
        headers,
      },
      ctx,
      SHIFT_FORM_EXTRACTION_TIMEOUT_MS,
    );
  }
}
