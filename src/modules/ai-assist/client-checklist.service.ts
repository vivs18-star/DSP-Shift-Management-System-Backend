import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { combineName } from '@common/utils';
import { ClientFileType } from '@modules/client-file-types/entities/client-file-type.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import { Patient } from '@modules/patient/entities/patient.entity';
import {
  CHECKLIST_ERROR_CODES,
  checklistBadRequest,
  checklistNotFound,
  toChecklistAiException,
} from './client-checklist.errors';
import {
  DocumentTextExtractor,
  type DocumentInspection,
} from './document-text.extractor';
import { GenerateClientChecklistDto } from './dto/generate-client-checklist.dto';
import { ShiftSummaryClient } from './shift-summary.client';
import type {
  ClientChecklistCategory,
  ClientChecklistDocumentInput,
  ClientChecklistExistingItem,
  ClientChecklistGenerateResponse,
  ClientChecklistSuggestion,
} from './shift-summary.types';

const FALLBACK_SOURCE_CATEGORY = 'Document';

export const MAX_CHARS_PER_DOCUMENT = 300_000;
export const MAX_CHARS_TOTAL = 300_000;

const SKIP_REASON_MESSAGES: Record<string, string> = {
  unsupported_type:
    'Unsupported file type. Text-based PDF and DOCX documents are supported.',
  image_only: 'Document appears to be image-only or has no extractable text.',
  parse_failed: 'Document could not be read as a text-based PDF or DOCX.',
  missing_on_disk: 'File is missing from storage.',
  truncated_total:
    'Skipped because the total extracted text limit was reached.',
};

export type DocumentUsedStatus = 'used' | 'skipped';

export interface DocumentUsedMeta {
  fileId: string;
  category: string;
  filename: string;
  status: DocumentUsedStatus;
  reason?: string;
  extractedChars?: number;
  truncated?: boolean;
}

const RETIRED_SUGGESTION_CATEGORIES: Record<string, ClientChecklistCategory> = {
  GOALS: 'DESIRED_OUTCOMES_GOALS',
  SUPPORT_NEEDS: 'SUPPORT_NEEDS_ADL_IADL',
};

function mapSuggestion(suggestion: ClientChecklistSuggestion) {
  return {
    label: suggestion.label,
    category:
      RETIRED_SUGGESTION_CATEGORIES[suggestion.category] ?? suggestion.category,
    actionable: suggestion.actionable,
    frequencyKind: suggestion.frequency_kind,
    intervalHours: suggestion.interval_hours ?? null,
    timesPerDay: suggestion.times_per_day ?? null,
    commentRequired: suggestion.comment_required,
    timeRequired: suggestion.time_required,
    confidence: suggestion.confidence,
    sourceFileId: suggestion.source_file_id,
    sourceFilename: suggestion.source_filename,
    sourceCategory: suggestion.source_category,
    evidenceExcerpt: suggestion.evidence_excerpt,
    rationale: suggestion.rationale,
  };
}

export type ClientChecklistSuggestionView = ReturnType<typeof mapSuggestion>;

export interface ClientChecklistResult {
  suggestions: ClientChecklistSuggestionView[];
  usage: ClientChecklistGenerateResponse['usage'];
  documentsUsed: DocumentUsedMeta[];
}

export interface ClientChecklistRunHooks {
  onOcrProgress?: (processedPages: number, totalPages: number) => void;
  /** Awaited after extraction, right before the AI request. */
  onGenerating?: () => Promise<void> | void;
}

@Injectable()
export class ClientChecklistService {
  private readonly logger = new Logger(ClientChecklistService.name);

  constructor(
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(FileRecord)
    private readonly fileRepo: Repository<FileRecord>,
    @InjectRepository(ClientFileType)
    private readonly clientFileTypeRepo: Repository<ClientFileType>,
    private readonly filesService: FilesService,
    private readonly documentTextExtractor: DocumentTextExtractor,
    private readonly shiftSummaryClient: ShiftSummaryClient,
  ) {}

  /** Validates the client and selected document; throws before any job exists. */
  async loadSource(
    dto: GenerateClientChecklistDto,
    orgId: string,
  ): Promise<{ client: Patient; file: FileRecord; category: string }> {
    const client = await this.patientRepo.findOne({
      where: { id: dto.clientId, orgId },
      select: ['id', 'firstName', 'lastName', 'carePlanLabels'],
    });
    if (!client) {
      throw checklistNotFound(
        CHECKLIST_ERROR_CODES.CLIENT_NOT_FOUND,
        'Client not found.',
      );
    }

    const selectedFile = await this.loadSelectedSourceFile(
      dto.clientId,
      orgId,
      dto.fileId,
    );
    return { client, ...selectedFile };
  }

  /** Embedded-text probe of the source; null when the file cannot be read. */
  async inspectSource(
    file: FileRecord,
    clientId: string,
    orgId: string,
  ): Promise<DocumentInspection | null> {
    const buffer = await this.readClientFile(file, clientId, orgId);
    if (!buffer) return null;
    return this.documentTextExtractor.inspect(
      buffer,
      file.originalFilename,
      file.mimeType,
    );
  }

  /** Extracts the selected document and asks the AI service for suggestions. */
  async run(
    dto: GenerateClientChecklistDto,
    orgId: string,
    userId: string,
    hooks: ClientChecklistRunHooks = {},
  ): Promise<ClientChecklistResult> {
    const { client, ...selectedFile } = await this.loadSource(dto, orgId);

    const { documents, documentsUsed } = await this.extractDocuments(
      [selectedFile],
      dto.clientId,
      orgId,
      hooks.onOcrProgress,
    );
    if (!documents.length) {
      const skipReasons = documentsUsed
        .filter((d) => d.status === 'skipped' && d.reason)
        .map((d) => d.reason);
      const detail = skipReasons.length
        ? ` Reason: ${skipReasons.join('; ')}`
        : '';
      throw checklistBadRequest(
        CHECKLIST_ERROR_CODES.DOC_UNREADABLE,
        `No extractable text from the selected document. Text-based PDF and DOCX are supported; image-only files are skipped.${detail}`,
      );
    }

    const existingItems = this.mapExistingItems(client);
    const clientName = combineName({
      names: [client.firstName, client.lastName],
    });

    this.logger.log(
      `Generating checklist suggestions for client ${dto.clientId} from ${documents.length} document(s)`,
    );

    await hooks.onGenerating?.();
    try {
      const { data } =
        await this.shiftSummaryClient.generateClientChecklistFromDocuments(
          {
            client_id: dto.clientId,
            client_name: clientName === '-' ? undefined : clientName,
            documents,
            existing_items: existingItems,
          },
          { orgId, userId },
        );

      return {
        suggestions: data.suggestions.map(mapSuggestion),
        usage: data.usage,
        documentsUsed,
      };
    } catch (error) {
      toChecklistAiException(error);
    }
  }

  private async readClientFile(
    file: FileRecord,
    clientId: string,
    orgId: string,
  ): Promise<Buffer | null> {
    try {
      const read = await this.filesService.readBufferForOrg(file.id, orgId);
      if (
        read.record.relatedEntityType !== FileRelatedEntityType.PATIENT ||
        read.record.relatedEntityId !== clientId
      ) {
        return null;
      }
      return read.buffer;
    } catch {
      return null;
    }
  }

  private async loadSelectedSourceFile(
    clientId: string,
    orgId: string,
    fileId: string,
  ): Promise<{ file: FileRecord; category: string }> {
    const today = new Date().toISOString().slice(0, 10);
    const types = await this.clientFileTypeRepo.find({
      where: { orgId, isActive: true, deletedAt: IsNull() },
      select: ['id', 'name'],
    });
    const file = await this.fileRepo.findOne({
      where: {
        id: fileId,
        orgId,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: clientId,
        isCurrent: true,
        deletedAt: IsNull(),
      },
    });
    if (!file) {
      throw checklistBadRequest(
        CHECKLIST_ERROR_CODES.DOC_NOT_FOUND,
        'Selected document was not found for this client.',
      );
    }
    if (file.expiresAt !== null && file.expiresAt < today) {
      throw checklistBadRequest(
        CHECKLIST_ERROR_CODES.DOC_EXPIRED,
        'Selected document has expired.',
      );
    }
    return { file, category: this.resolveSourceCategory(file, types) };
  }

  private resolveSourceCategory(
    file: FileRecord,
    types: Array<Pick<ClientFileType, 'id' | 'name'>>,
  ): string {
    const typeName = file.clientFileTypeId
      ? types.find((row) => row.id === file.clientFileTypeId)?.name
      : undefined;
    const category = (typeName ?? file.documentType ?? '').trim();
    return category || FALLBACK_SOURCE_CATEGORY;
  }

  private async extractDocuments(
    selectedFiles: Array<{
      file: FileRecord;
      category: string;
    }>,
    clientId: string,
    orgId: string,
    onOcrProgress?: ClientChecklistRunHooks['onOcrProgress'],
  ): Promise<{
    documents: ClientChecklistDocumentInput[];
    documentsUsed: DocumentUsedMeta[];
  }> {
    const documents: ClientChecklistDocumentInput[] = [];
    const documentsUsed: DocumentUsedMeta[] = [];
    let remainingTotal = MAX_CHARS_TOTAL;

    for (const { file, category } of selectedFiles) {
      if (remainingTotal <= 0) {
        documentsUsed.push({
          fileId: file.id,
          category,
          filename: file.originalFilename,
          status: 'skipped',
          reason: SKIP_REASON_MESSAGES.truncated_total,
        });
        this.logger.warn(
          `Skipped client file ${file.id} (${category}): total character cap reached`,
        );
        continue;
      }

      const buffer = await this.readClientFile(file, clientId, orgId);
      if (!buffer) {
        documentsUsed.push({
          fileId: file.id,
          category,
          filename: file.originalFilename,
          status: 'skipped',
          reason: SKIP_REASON_MESSAGES.missing_on_disk,
        });
        this.logger.warn(
          `Skipped client file ${file.id} (${category}): missing on disk`,
        );
        continue;
      }

      const extracted = await this.documentTextExtractor.extractFromBuffer(
        buffer,
        file.originalFilename,
        file.mimeType,
        {
          maxChars: Math.min(MAX_CHARS_PER_DOCUMENT, remainingTotal),
          onOcrProgress,
        },
      );
      if (!extracted.ok) {
        documentsUsed.push({
          fileId: file.id,
          category,
          filename: file.originalFilename,
          status: 'skipped',
          reason: SKIP_REASON_MESSAGES[extracted.reason],
        });
        this.logger.warn(
          `Skipped client file ${file.id} (${category}): ${extracted.reason}`,
        );
        continue;
      }

      const perDoc = extracted.text.slice(0, MAX_CHARS_PER_DOCUMENT);
      const truncatedPerDoc = perDoc.length < extracted.text.length;
      const text = perDoc.slice(0, remainingTotal);
      const truncatedTotal = text.length < perDoc.length;
      remainingTotal -= text.length;

      documents.push({
        file_id: file.id,
        category,
        filename: file.originalFilename,
        text,
      });
      documentsUsed.push({
        fileId: file.id,
        category,
        filename: file.originalFilename,
        status: 'used',
        extractedChars: text.length,
        truncated: truncatedPerDoc || truncatedTotal,
      });
    }

    return { documents, documentsUsed };
  }

  private mapExistingItems(client: Patient): ClientChecklistExistingItem[] {
    const labels = client.carePlanLabels ?? [];
    return labels
      .map((item) => ({
        label: (item.label ?? '').trim(),
        category: item.category,
      }))
      .filter((item) => item.label.length > 0);
  }
}
