import { dirname, join } from 'path';
import { Injectable, Logger } from '@nestjs/common';
import type { PDFParse } from 'pdf-parse';
import { createScheduler, createWorker, OEM } from 'tesseract.js';

export const OCR_WORKER_COUNT = 4;
export const OCR_RENDER_SCALE = 1.5;
/** OCR only runs inside background checklist jobs, so no gateway limit applies. */
export const OCR_TIME_BUDGET_MS = 10 * 60_000;

export interface PdfOcrOptions {
  /** Stop once this many characters have been recognized. */
  maxChars: number;
  timeBudgetMs?: number;
  onProgress?: (processedPages: number, totalPages: number) => void;
}

function normalizeOcrText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Bundled with the API so OCR never downloads language data at runtime. */
function englishLangPath(): string {
  const pkg = require.resolve('@tesseract.js-data/eng/package.json');
  return join(dirname(pkg), '4.0.0_best_int');
}

@Injectable()
export class PdfOcrExtractor {
  private readonly logger = new Logger(PdfOcrExtractor.name);

  /**
   * OCR scanned PDF pages in page order. Returns text keyed by page number;
   * pages not reached before the character or time budget are omitted.
   */
  async recognizePages(
    parser: PDFParse,
    pageNumbers: number[],
    options: PdfOcrOptions,
  ): Promise<Map<number, string>> {
    const texts = new Map<number, string>();
    if (!pageNumbers.length) return texts;

    const timeBudgetMs = options.timeBudgetMs ?? OCR_TIME_BUDGET_MS;
    const startedAt = Date.now();
    const scheduler = createScheduler();
    let recognizedChars = 0;

    try {
      const langPath = englishLangPath();
      const workerCount = Math.min(OCR_WORKER_COUNT, pageNumbers.length);
      for (let i = 0; i < workerCount; i += 1) {
        scheduler.addWorker(
          await createWorker('eng', OEM.LSTM_ONLY, {
            langPath,
            gzip: true,
            cacheMethod: 'none',
          }),
        );
      }

      for (let i = 0; i < pageNumbers.length; i += workerCount) {
        if (recognizedChars >= options.maxChars) break;
        if (Date.now() - startedAt >= timeBudgetMs) {
          this.logger.warn(
            `OCR time budget reached after ${texts.size}/${pageNumbers.length} scanned page(s)`,
          );
          break;
        }

        const batch = pageNumbers.slice(i, i + workerCount);
        const shots = await parser.getScreenshot({
          partial: batch,
          scale: OCR_RENDER_SCALE,
          imageBuffer: true,
          imageDataUrl: false,
        });
        const results = await Promise.all(
          shots.pages.map(async (page) => {
            const { data } = await scheduler.addJob(
              'recognize',
              Buffer.from(page.data),
            );
            const rawText: unknown = data.text;
            const text = typeof rawText === 'string' ? rawText : '';
            return { num: page.pageNumber, text: normalizeOcrText(text) };
          }),
        );
        for (const { num, text } of results) {
          texts.set(num, text);
          recognizedChars += text.length;
        }
        options.onProgress?.(texts.size, pageNumbers.length);
      }
    } finally {
      await scheduler.terminate();
    }

    this.logger.log(
      `OCR recognized ${texts.size}/${pageNumbers.length} scanned page(s) in ${Date.now() - startedAt}ms`,
    );
    return texts;
  }
}
