import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { promises as fs } from 'fs';
import { successResponse } from '@common/utils';
import type { AuthTokenPayload } from '@common/types';
import { DocumentTextExtractor } from '@modules/ai-assist/document-text.extractor';
import {
  CLIENT_DOCUMENT_AI_ERROR_CODES,
  ClientDocumentAiClient,
  type ClientDocumentAiInput,
} from './client-document-ai.client';
import {
  buildClientPrefillSystemPrompt,
  normalizeClientPrefill,
  parseModelJson,
} from './client-document-prefill.util';

/** Upper bound on document text sent to the model. */
export const CLIENT_DOCUMENT_MAX_CHARS = 60_000;
/** Multipart limit for the uploaded document. */
export const CLIENT_DOCUMENT_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
/** Images are inlined as base64 for vision models; keep them modest. */
export const CLIENT_DOCUMENT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

type DocumentKind = 'pdf' | 'docx' | 'txt' | 'image' | 'unsupported';

export interface ClientDocumentMeta {
  filename: string;
  mimeType: string | null;
  sizeBytes: number;
  kind: Exclude<DocumentKind, 'unsupported'>;
  textChars: number;
  truncated: boolean;
  provider: string;
  model: string;
}

function extensionOf(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx < 0 ? '' : filename.slice(idx).toLowerCase();
}

export function detectClientDocumentKind(
  filename: string,
  mimeType: string | null | undefined,
): DocumentKind {
  const ext = extensionOf(filename);
  const mime = (mimeType ?? '').trim().toLowerCase();
  if (ext === '.pdf' || mime === 'application/pdf') return 'pdf';
  if (
    ext === '.docx' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (ext === '.txt' || mime === 'text/plain') return 'txt';
  if (IMAGE_MIME_BY_EXT[ext] || mime === 'image/png' || mime === 'image/jpeg') {
    return 'image';
  }
  return 'unsupported';
}

/**
 * "Create new client via document": reads an uploaded document (e.g. an ISP),
 * asks the configured (local by default) model for client details and returns
 * a prefill payload. Never persists a client and always deletes the upload.
 */
@Injectable()
export class ClientDocumentPrefillService {
  private readonly logger = new Logger(ClientDocumentPrefillService.name);

  constructor(
    private readonly documentTextExtractor: DocumentTextExtractor,
    private readonly aiClient: ClientDocumentAiClient,
  ) {}

  async extractFromDocument(
    file: Express.Multer.File | undefined,
    user: AuthTokenPayload,
  ) {
    if (!user.org_id) {
      await this.cleanup(file);
      throw new NotFoundException('Organization not found');
    }
    if (!file) {
      throw new BadRequestException('A document file is required.');
    }

    try {
      const filename = file.originalname || 'document';
      const mimeType = file.mimetype || null;
      const kind = detectClientDocumentKind(filename, mimeType);
      if (kind === 'unsupported') {
        throw new BadRequestException({
          code: CLIENT_DOCUMENT_AI_ERROR_CODES.UNSUPPORTED,
          message:
            'Unsupported document type. Upload a PDF, DOCX, TXT, PNG or JPG file.',
        });
      }

      // Fail fast before reading/parsing when extraction cannot run.
      const config = this.aiClient.assertConfigured();

      const buffer = await this.readBuffer(file);
      const { input, textChars, truncated } = await this.buildInput(
        kind,
        buffer,
        filename,
        mimeType,
      );

      const content = await this.aiClient.complete(
        buildClientPrefillSystemPrompt(),
        input,
      );
      const parsed = parseModelJson(content);
      if (!parsed) {
        throw new BadGatewayException({
          code: CLIENT_DOCUMENT_AI_ERROR_CODES.INVALID_RESPONSE,
          message: 'AI service returned an invalid response.',
        });
      }

      const { fields, missingFields } = normalizeClientPrefill(parsed);
      const documentMeta: ClientDocumentMeta = {
        filename,
        mimeType,
        sizeBytes: file.size ?? buffer.length,
        kind,
        textChars,
        truncated,
        provider: config.provider,
        model: config.model,
      };

      return successResponse(
        { fields, missingFields, documentMeta },
        'Client details extracted from document. Review before saving.',
      );
    } finally {
      await this.cleanup(file);
    }
  }

  private async buildInput(
    kind: Exclude<DocumentKind, 'unsupported'>,
    buffer: Buffer,
    filename: string,
    mimeType: string | null,
  ): Promise<{
    input: ClientDocumentAiInput;
    textChars: number;
    truncated: boolean;
  }> {
    if (kind === 'image') {
      if (buffer.length > CLIENT_DOCUMENT_MAX_IMAGE_BYTES) {
        throw new BadRequestException({
          code: CLIENT_DOCUMENT_AI_ERROR_CODES.UNREADABLE,
          message: 'Image is too large. Upload an image under 10 MB.',
        });
      }
      const imageMime =
        mimeType === 'image/png' || mimeType === 'image/jpeg'
          ? mimeType
          : (IMAGE_MIME_BY_EXT[extensionOf(filename)] ?? 'image/png');
      return {
        input: {
          kind: 'image',
          mimeType: imageMime,
          base64: buffer.toString('base64'),
        },
        textChars: 0,
        truncated: false,
      };
    }

    let text: string;
    if (kind === 'txt') {
      text = buffer
        .toString('utf8')
        .replace(new RegExp(String.fromCharCode(0), 'g'), '')
        .replace(/[ \t]+/g, ' ')
        .trim();
    } else {
      const result = await this.documentTextExtractor.extractFromBuffer(
        buffer,
        filename,
        mimeType,
        { maxChars: CLIENT_DOCUMENT_MAX_CHARS },
      );
      if (!result.ok) {
        throw new BadRequestException({
          code:
            result.reason === 'unsupported_type'
              ? CLIENT_DOCUMENT_AI_ERROR_CODES.UNSUPPORTED
              : CLIENT_DOCUMENT_AI_ERROR_CODES.UNREADABLE,
          message:
            result.reason === 'image_only'
              ? 'No readable text was found in the document.'
              : 'The document could not be read.',
        });
      }
      text = result.text;
    }

    if (!text) {
      throw new BadRequestException({
        code: CLIENT_DOCUMENT_AI_ERROR_CODES.UNREADABLE,
        message: 'No readable text was found in the document.',
      });
    }

    const truncated = text.length > CLIENT_DOCUMENT_MAX_CHARS;
    const clipped = truncated ? text.slice(0, CLIENT_DOCUMENT_MAX_CHARS) : text;
    return {
      input: { kind: 'text', text: clipped },
      textChars: clipped.length,
      truncated,
    };
  }

  private async readBuffer(file: Express.Multer.File): Promise<Buffer> {
    if (file.buffer?.length) return file.buffer;
    if (file.path) return fs.readFile(file.path);
    throw new BadRequestException({
      code: CLIENT_DOCUMENT_AI_ERROR_CODES.UNREADABLE,
      message: 'Could not read the uploaded document.',
    });
  }

  /** Uploaded documents are transient: remove the temp file, keep no copy. */
  private async cleanup(file: Express.Multer.File | undefined): Promise<void> {
    if (!file?.path) return;
    try {
      await fs.unlink(file.path);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        this.logger.warn(
          `Failed to delete temporary client document (${code})`,
        );
      }
    }
  }
}
