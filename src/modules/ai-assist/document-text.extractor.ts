import { Injectable, Logger } from '@nestjs/common';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { PdfOcrExtractor } from './pdf-ocr.extractor';

export type DocumentExtractSkipReason =
  | 'unsupported_type'
  | 'image_only'
  | 'parse_failed';

export type DocumentExtractResult =
  | { ok: true; text: string }
  | { ok: false; reason: DocumentExtractSkipReason };

export interface DocumentExtractOptions {
  /** Upper bound on characters the caller will use; limits OCR work. */
  maxChars?: number;
  /** Called after each OCR batch with pages done / scanned pages total. */
  onOcrProgress?: (processedPages: number, totalPages: number) => void;
}

/** Cheap pre-check used to decide between inline and background generation. */
export interface DocumentInspection {
  kind: 'pdf' | 'docx' | 'unsupported';
  totalPages: number;
  scannedPages: number;
  textChars: number;
}

interface PdfPageText {
  num: number;
  text: string;
}

const PDF_MIME = 'application/pdf';
const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** Pages with less embedded text than this are treated as scanned images. */
export const MIN_PAGE_TEXT_CHARS = 20;
const DEFAULT_MAX_CHARS = 120_000;

@Injectable()
export class DocumentTextExtractor {
  private readonly logger = new Logger(DocumentTextExtractor.name);

  constructor(private readonly pdfOcrExtractor: PdfOcrExtractor) {}

  async extractFromBuffer(
    buffer: Buffer,
    filename: string,
    mimeType: string | null,
    options: DocumentExtractOptions = {},
  ): Promise<DocumentExtractResult> {
    const kind = this.detectKind(buffer, filename, mimeType);
    if (kind === 'unsupported') {
      return { ok: false, reason: 'unsupported_type' };
    }

    try {
      const raw =
        kind === 'pdf'
          ? await this.extractPdf(buffer, options)
          : await this.extractDocx(buffer);
      const text = this.normalizeExtractedText(raw);
      if (!text) {
        return { ok: false, reason: 'image_only' };
      }
      return { ok: true, text };
    } catch (error) {
      this.logger.warn(
        `Failed to extract text from "${filename}" (${kind}): ${error instanceof Error ? error.message : String(error)}`,
      );
      return { ok: false, reason: 'parse_failed' };
    }
  }

  /** Embedded-text scan only (no OCR); failures report zero counts. */
  async inspect(
    buffer: Buffer,
    filename: string,
    mimeType: string | null,
  ): Promise<DocumentInspection> {
    const kind = this.detectKind(buffer, filename, mimeType);
    const empty = { kind, totalPages: 0, scannedPages: 0, textChars: 0 };
    if (kind === 'unsupported') return empty;

    try {
      if (kind === 'docx') {
        const text = this.normalizeExtractedText(
          await this.extractDocx(buffer),
        );
        return { ...empty, textChars: text.length };
      }
      const parser = new PDFParse({ data: Uint8Array.from(buffer) });
      try {
        const pages = await this.readPdfPages(parser);
        return {
          kind,
          totalPages: pages.length,
          scannedPages: this.scannedPageNumbers(pages).length,
          textChars: pages.reduce((sum, page) => sum + page.text.length, 0),
        };
      } finally {
        await parser.destroy();
      }
    } catch {
      return empty;
    }
  }

  private detectKind(
    buffer: Buffer,
    filename: string,
    mimeType: string | null,
  ): 'pdf' | 'docx' | 'unsupported' {
    const ext = this.extensionOf(filename);
    const mime = (mimeType ?? '').trim().toLowerCase();

    if (this.isPdfMagic(buffer) || ext === '.pdf' || mime === PDF_MIME) {
      return 'pdf';
    }
    if (ext === '.docx' || mime === DOCX_MIME) {
      return this.isZipMagic(buffer) ? 'docx' : 'unsupported';
    }
    return 'unsupported';
  }

  private async extractPdf(
    buffer: Buffer,
    options: DocumentExtractOptions,
  ): Promise<string> {
    const parser = new PDFParse({ data: Uint8Array.from(buffer) });
    try {
      const pages = await this.readPdfPages(parser);
      const scannedPages = this.scannedPageNumbers(pages);
      if (!scannedPages.length) {
        return pages.map((page) => page.text).join('\n');
      }

      const ocrText = await this.recognizeScannedPages(
        parser,
        scannedPages,
        options,
      );
      return pages.map((page) => ocrText.get(page.num) ?? page.text).join('\n');
    } finally {
      await parser.destroy();
    }
  }

  private async readPdfPages(parser: PDFParse): Promise<PdfPageText[]> {
    const result = await parser.getText({ pageJoiner: '' });
    return (result?.pages ?? []).map((page) => ({
      num: page.num,
      text: this.normalizeExtractedText(page.text ?? ''),
    }));
  }

  private scannedPageNumbers(pages: PdfPageText[]): number[] {
    return pages
      .filter((page) => page.text.length < MIN_PAGE_TEXT_CHARS)
      .map((page) => page.num);
  }

  private async recognizeScannedPages(
    parser: PDFParse,
    pageNumbers: number[],
    options: DocumentExtractOptions,
  ): Promise<Map<number, string>> {
    try {
      return await this.pdfOcrExtractor.recognizePages(parser, pageNumbers, {
        maxChars: options.maxChars ?? DEFAULT_MAX_CHARS,
        onProgress: options.onOcrProgress,
      });
    } catch (error) {
      this.logger.warn(
        `OCR failed for ${pageNumbers.length} scanned page(s): ${error instanceof Error ? error.message : String(error)}`,
      );
      return new Map();
    }
  }

  private async extractDocx(buffer: Buffer): Promise<string> {
    const result = await mammoth.extractRawText({ buffer });
    return result?.value ?? '';
  }

  private normalizeExtractedText(value: string): string {
    return value
      .replace(new RegExp(String.fromCharCode(0), 'g'), '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extensionOf(filename: string): string {
    const idx = filename.lastIndexOf('.');
    if (idx < 0) return '';
    return filename.slice(idx).toLowerCase();
  }

  private isPdfMagic(buffer: Buffer): boolean {
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46
    );
  }

  private isZipMagic(buffer: Buffer): boolean {
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
      (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
    );
  }
}
