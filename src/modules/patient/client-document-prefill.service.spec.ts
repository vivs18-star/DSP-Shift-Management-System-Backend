import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { resolveClientDocumentAiConfig } from '@config/ai.config';
import {
  CLIENT_DOCUMENT_AI_ERROR_CODES,
  ClientDocumentAiClient,
} from './client-document-ai.client';
import {
  ClientDocumentPrefillService,
  detectClientDocumentKind,
} from './client-document-prefill.service';

jest.mock('@modules/ai-assist/document-text.extractor', () => ({
  DocumentTextExtractor: class DocumentTextExtractor {},
}));

const USER = { id: 'user-1', org_id: 'org-1' };

function makeClient(env: Record<string, string | undefined>) {
  const config = resolveClientDocumentAiConfig(env);
  const configService = {
    get: jest.fn((key: string) =>
      key === 'clientDocumentAi' ? config : undefined,
    ),
  } as unknown as ConfigService;
  return new ClientDocumentAiClient(configService);
}

function okResponse(content: unknown) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({ choices: [{ message: { content } }] }),
  };
}

async function expectCode(
  promise: Promise<unknown>,
  Ctor: new (...args: never[]) => HttpException,
  code: string,
) {
  const error = await promise.then(
    () => null,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(Ctor);
  expect((error as HttpException).getResponse()).toEqual(
    expect.objectContaining({ code }),
  );
}

describe('resolveClientDocumentAiConfig', () => {
  it('defaults to a local model endpoint and needs a model', () => {
    const config = resolveClientDocumentAiConfig({});
    expect(config.provider).toBe('local');
    expect(config.baseUrl).toBe('http://localhost:11434/v1');
    expect(config.external).toBe(false);
    expect(config.configured).toBe(false);
  });

  it('is configured for a local model without an API key', () => {
    const config = resolveClientDocumentAiConfig({
      AI_MODEL: 'llama3.1',
      AI_BASE_URL: 'http://ollama:11434/v1/',
    });
    expect(config.configured).toBe(true);
    expect(config.baseUrl).toBe('http://ollama:11434/v1');
  });

  it('blocks cloud providers for PHI unless explicitly allowed', () => {
    const blocked = resolveClientDocumentAiConfig({
      AI_PROVIDER: 'openai',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_KEY: 'key',
    });
    expect(blocked.configured).toBe(false);
    expect(blocked.unavailableReason).toContain('PHI');

    const allowed = resolveClientDocumentAiConfig({
      AI_PROVIDER: 'openai',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_KEY: 'key',
      AI_ALLOW_EXTERNAL_PHI: 'true',
    });
    expect(allowed.configured).toBe(true);
    expect(allowed.baseUrl).toBe('https://api.openai.com/v1');
  });
});

describe('detectClientDocumentKind', () => {
  it('maps supported extensions and mime types', () => {
    expect(detectClientDocumentKind('isp.pdf', null)).toBe('pdf');
    expect(detectClientDocumentKind('isp.docx', null)).toBe('docx');
    expect(detectClientDocumentKind('notes', 'text/plain')).toBe('txt');
    expect(detectClientDocumentKind('scan.JPG', null)).toBe('image');
    expect(detectClientDocumentKind('sheet.xlsx', null)).toBe('unsupported');
  });
});

describe('ClientDocumentPrefillService', () => {
  const originalFetch = global.fetch;
  let extractFromBuffer: jest.Mock;
  let fetchMock: jest.Mock;

  const build = (env: Record<string, string | undefined> = {}) =>
    new ClientDocumentPrefillService(
      { extractFromBuffer } as never,
      makeClient({ AI_MODEL: 'llama3.1', ...env }),
    );

  beforeEach(() => {
    extractFromBuffer = jest.fn().mockResolvedValue({
      ok: true,
      text: 'Individual Support Plan. Name: Jane Doe. Phone: (503) 555-1234.',
    });
    fetchMock = jest.fn().mockResolvedValue(
      okResponse(
        JSON.stringify({
          fields: {
            firstName: { value: 'Jane', confidence: 0.95 },
            lastName: { value: 'Doe', confidence: 0.95 },
            phone: { value: '(503) 555-1234', confidence: 0.9 },
            address: { value: null, confidence: 0 },
          },
        }),
      ),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('returns a prefill payload with found/missing flags from a PDF', async () => {
    const file = {
      originalname: 'isp.pdf',
      mimetype: 'application/pdf',
      size: 12,
      buffer: Buffer.from('%PDF-1.4 mock'),
    } as Express.Multer.File;

    const result = await build().extractFromDocument(file, USER);

    expect(extractFromBuffer).toHaveBeenCalledWith(
      file.buffer,
      'isp.pdf',
      'application/pdf',
      expect.objectContaining({ maxChars: expect.any(Number) }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:11434/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as { body: string }).body,
    );
    expect(body.model).toBe('llama3.1');
    expect(body.messages[1].content).toContain('Jane Doe');

    expect(result.data.fields.firstName).toEqual({
      value: 'Jane',
      found: true,
      confidence: 0.95,
    });
    expect(result.data.fields.phone.value).toBe('+1 503-555-1234');
    expect(result.data.fields.address.found).toBe(false);
    expect(result.data.missingFields).toContain('address');
    expect(result.data.documentMeta).toEqual(
      expect.objectContaining({ kind: 'pdf', provider: 'local' }),
    );
  });

  it('reads TXT files directly and deletes the temp upload', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'client-doc-'));
    const filePath = path.join(dir, 'isp.txt');
    await fs.writeFile(filePath, 'Client: Jane Doe');
    const file = {
      originalname: 'isp.txt',
      mimetype: 'text/plain',
      size: 16,
      path: filePath,
    } as Express.Multer.File;

    await build().extractFromDocument(file, USER);

    expect(extractFromBuffer).not.toHaveBeenCalled();
    await expect(fs.access(filePath)).rejects.toBeDefined();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('sends images to the model as a data URL', async () => {
    const file = {
      originalname: 'isp.png',
      mimetype: 'image/png',
      size: 3,
      buffer: Buffer.from('png'),
    } as Express.Multer.File;

    await build().extractFromDocument(file, USER);

    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as { body: string }).body,
    );
    expect(body.messages[1].content[1].image_url.url).toBe(
      `data:image/png;base64,${Buffer.from('png').toString('base64')}`,
    );
  });

  it('requires a file', async () => {
    await expect(
      build().extractFromDocument(undefined, USER),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unsupported types', async () => {
    const file = {
      originalname: 'sheet.xlsx',
      mimetype: 'application/octet-stream',
      buffer: Buffer.from('x'),
    } as Express.Multer.File;
    await expectCode(
      build().extractFromDocument(file, USER),
      BadRequestException,
      CLIENT_DOCUMENT_AI_ERROR_CODES.UNSUPPORTED,
    );
  });

  it('reports unreadable documents', async () => {
    extractFromBuffer.mockResolvedValue({ ok: false, reason: 'parse_failed' });
    const file = {
      originalname: 'isp.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('%PDF'),
    } as Express.Multer.File;
    await expectCode(
      build().extractFromDocument(file, USER),
      BadRequestException,
      CLIENT_DOCUMENT_AI_ERROR_CODES.UNREADABLE,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 503 without calling any model when unconfigured', async () => {
    const file = {
      originalname: 'isp.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('%PDF'),
    } as Express.Multer.File;
    await expectCode(
      build({ AI_MODEL: '' }).extractFromDocument(file, USER),
      ServiceUnavailableException,
      CLIENT_DOCUMENT_AI_ERROR_CODES.UNCONFIGURED,
    );
    expect(extractFromBuffer).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps model timeouts and invalid replies', async () => {
    const file = {
      originalname: 'isp.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('%PDF'),
    } as Express.Multer.File;

    const abort = new Error('aborted');
    abort.name = 'AbortError';
    fetchMock.mockRejectedValueOnce(abort);
    await expectCode(
      build().extractFromDocument(file, USER),
      GatewayTimeoutException,
      CLIENT_DOCUMENT_AI_ERROR_CODES.TIMEOUT,
    );

    fetchMock.mockResolvedValueOnce(okResponse('I cannot help with that.'));
    await expectCode(
      build().extractFromDocument(file, USER),
      BadGatewayException,
      CLIENT_DOCUMENT_AI_ERROR_CODES.INVALID_RESPONSE,
    );

    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    await expectCode(
      build().extractFromDocument(file, USER),
      BadGatewayException,
      CLIENT_DOCUMENT_AI_ERROR_CODES.UNAVAILABLE,
    );
  });
});
