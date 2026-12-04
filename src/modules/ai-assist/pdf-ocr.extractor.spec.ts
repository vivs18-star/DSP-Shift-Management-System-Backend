import type { PDFParse } from 'pdf-parse';
import { OCR_WORKER_COUNT, PdfOcrExtractor } from './pdf-ocr.extractor';

const addWorker = jest.fn();
const addJob = jest.fn();
const terminate = jest.fn();

jest.mock('tesseract.js', () => ({
  OEM: { LSTM_ONLY: 1 },
  createWorker: jest.fn().mockResolvedValue({}),
  createScheduler: jest.fn(() => ({ addWorker, addJob, terminate })),
}));

const pageRange = (count: number) =>
  Array.from({ length: count }, (_, index) => index + 1);

describe('PdfOcrExtractor', () => {
  const extractor = new PdfOcrExtractor();
  const getScreenshot = jest.fn();
  const parser = { getScreenshot } as unknown as PDFParse;

  beforeEach(() => {
    jest.clearAllMocks();
    terminate.mockResolvedValue(undefined);
    getScreenshot.mockImplementation(({ partial }: { partial: number[] }) =>
      Promise.resolve({
        pages: partial.map((pageNumber) => ({
          pageNumber,
          data: new Uint8Array([pageNumber]),
        })),
      }),
    );
    addJob.mockImplementation((_job: string, image: Buffer) =>
      Promise.resolve({ data: { text: `  page   ${image[0]} text ` } }),
    );
  });

  it('recognizes every scanned page in order and normalizes whitespace', async () => {
    const texts = await extractor.recognizePages(parser, [2, 5], {
      maxChars: 10_000,
    });
    expect([...texts.entries()]).toEqual([
      [2, 'page 2 text'],
      [5, 'page 5 text'],
    ]);
    expect(addWorker).toHaveBeenCalledTimes(2);
    expect(terminate).toHaveBeenCalled();
  });

  it('stops rendering further batches once the character budget is reached', async () => {
    const pages = pageRange(OCR_WORKER_COUNT * 3);
    const texts = await extractor.recognizePages(parser, pages, {
      maxChars: 1,
    });
    expect(getScreenshot).toHaveBeenCalledTimes(1);
    expect([...texts.keys()]).toEqual(pages.slice(0, OCR_WORKER_COUNT));
  });

  it('stops when the time budget is exhausted', async () => {
    const texts = await extractor.recognizePages(parser, pageRange(8), {
      maxChars: 10_000,
      timeBudgetMs: 0,
    });
    expect(getScreenshot).not.toHaveBeenCalled();
    expect(texts.size).toBe(0);
    expect(terminate).toHaveBeenCalled();
  });

  it('returns no text without starting workers when no pages are scanned', async () => {
    const texts = await extractor.recognizePages(parser, [], {
      maxChars: 10_000,
    });
    expect(texts.size).toBe(0);
    expect(addWorker).not.toHaveBeenCalled();
  });
});
