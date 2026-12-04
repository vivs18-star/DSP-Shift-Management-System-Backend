import { DocumentTextExtractor } from './document-text.extractor';
import type { PdfOcrExtractor } from './pdf-ocr.extractor';

const getText = jest.fn();
const destroy = jest.fn();

jest.mock('pdf-parse', () => ({
  PDFParse: jest.fn().mockImplementation(() => ({
    getText,
    destroy,
  })),
}));

jest.mock('mammoth', () => ({
  __esModule: true,
  default: { extractRawText: jest.fn() },
}));

import mammoth from 'mammoth';

const textPages = (...texts: string[]) => ({
  pages: texts.map((text, index) => ({ num: index + 1, text })),
});

describe('DocumentTextExtractor', () => {
  const recognizePages = jest.fn();
  const extractor = new DocumentTextExtractor({
    recognizePages,
  } as unknown as PdfOcrExtractor);
  const extractRawText = mammoth.extractRawText as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    getText.mockResolvedValue(textPages('Medication twice daily.'));
    destroy.mockResolvedValue(undefined);
    extractRawText.mockResolvedValue({ value: 'Risk of falls noted.' });
    recognizePages.mockResolvedValue(new Map());
  });

  it('extracts text from a PDF buffer without OCR', async () => {
    const buffer = Buffer.from('%PDF-1.4 mock');
    const result = await extractor.extractFromBuffer(
      buffer,
      'plan.pdf',
      'application/pdf',
    );
    expect(result).toEqual({ ok: true, text: 'Medication twice daily.' });
    expect(getText).toHaveBeenCalledWith({ pageJoiner: '' });
    expect(recognizePages).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalled();
  });

  it('OCRs scanned pages that have no text layer', async () => {
    getText.mockResolvedValue(textPages('', '   '));
    recognizePages.mockResolvedValue(
      new Map([
        [1, 'Lock all cabinets before active hours.'],
        [2, 'Supervise during meals.'],
      ]),
    );
    const result = await extractor.extractFromBuffer(
      Buffer.from('%PDF-1.3'),
      'scan.pdf',
      'application/pdf',
      { maxChars: 5000 },
    );
    expect(recognizePages).toHaveBeenCalledWith(expect.anything(), [1, 2], {
      maxChars: 5000,
    });
    expect(result).toEqual({
      ok: true,
      text: 'Lock all cabinets before active hours. Supervise during meals.',
    });
  });

  it('OCRs only the scanned pages of a mixed PDF and keeps page order', async () => {
    getText.mockResolvedValue(
      textPages('Typed intro page with enough embedded text.', ''),
    );
    recognizePages.mockResolvedValue(new Map([[2, 'Scanned page two.']]));
    const result = await extractor.extractFromBuffer(
      Buffer.from('%PDF-1.4'),
      'mixed.pdf',
      'application/pdf',
    );
    expect(recognizePages).toHaveBeenCalledWith(expect.anything(), [2], {
      maxChars: 120_000,
    });
    expect(result).toEqual({
      ok: true,
      text: 'Typed intro page with enough embedded text. Scanned page two.',
    });
  });

  it('treats a scanned PDF as image-only when OCR finds no text', async () => {
    getText.mockResolvedValue(textPages(''));
    const result = await extractor.extractFromBuffer(
      Buffer.from('%PDF-1.4'),
      'scan.pdf',
      'application/pdf',
    );
    expect(result).toEqual({ ok: false, reason: 'image_only' });
  });

  it('treats a scanned PDF as image-only when OCR throws', async () => {
    getText.mockResolvedValue(textPages(''));
    recognizePages.mockRejectedValue(new Error('worker crashed'));
    const result = await extractor.extractFromBuffer(
      Buffer.from('%PDF-1.4'),
      'scan.pdf',
      'application/pdf',
    );
    expect(result).toEqual({ ok: false, reason: 'image_only' });
    expect(destroy).toHaveBeenCalled();
  });

  it('extracts text from a DOCX buffer', async () => {
    const buffer = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]);
    const result = await extractor.extractFromBuffer(
      buffer,
      'isp.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(result).toEqual({ ok: true, text: 'Risk of falls noted.' });
    expect(extractRawText).toHaveBeenCalled();
  });

  it('skips unsupported image files', async () => {
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const result = await extractor.extractFromBuffer(
      buffer,
      'scan.jpg',
      'image/jpeg',
    );
    expect(result).toEqual({ ok: false, reason: 'unsupported_type' });
    expect(getText).not.toHaveBeenCalled();
  });

  it('passes OCR progress through to the OCR extractor', async () => {
    getText.mockResolvedValue(textPages(''));
    const onOcrProgress = jest.fn();
    await extractor.extractFromBuffer(
      Buffer.from('%PDF-1.3'),
      'scan.pdf',
      'application/pdf',
      { onOcrProgress },
    );
    expect(recognizePages).toHaveBeenCalledWith(
      expect.anything(),
      [1],
      expect.objectContaining({ onProgress: onOcrProgress }),
    );
  });

  describe('inspect', () => {
    it('counts scanned pages and embedded text without OCR', async () => {
      getText.mockResolvedValue(
        textPages('Typed intro page with enough embedded text.', '', ' '),
      );
      const result = await extractor.inspect(
        Buffer.from('%PDF-1.4'),
        'mixed.pdf',
        'application/pdf',
      );
      expect(result).toEqual({
        kind: 'pdf',
        totalPages: 3,
        scannedPages: 2,
        textChars: 'Typed intro page with enough embedded text.'.length,
      });
      expect(recognizePages).not.toHaveBeenCalled();
      expect(destroy).toHaveBeenCalled();
    });

    it('reports DOCX text length', async () => {
      const result = await extractor.inspect(
        Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]),
        'isp.docx',
        null,
      );
      expect(result).toEqual({
        kind: 'docx',
        totalPages: 0,
        scannedPages: 0,
        textChars: 'Risk of falls noted.'.length,
      });
    });

    it('returns zero counts when parsing fails', async () => {
      getText.mockRejectedValue(new Error('bad pdf'));
      const result = await extractor.inspect(
        Buffer.from('%PDF-1.4'),
        'broken.pdf',
        'application/pdf',
      );
      expect(result).toEqual({
        kind: 'pdf',
        totalPages: 0,
        scannedPages: 0,
        textChars: 0,
      });
    });
  });
});
