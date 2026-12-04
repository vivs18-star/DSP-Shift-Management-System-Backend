import 'dotenv/config';

import { TranslationService } from './translation.service';

const hasGoogleTranslateApiKey = Boolean(
  process.env.GOOGLE_TRANSLATE_API_KEY?.trim(),
);

function restoreGoogleTranslateApiKey(value: string | undefined): void {
  if (value === undefined) {
    delete process.env.GOOGLE_TRANSLATE_API_KEY;
    return;
  }

  process.env.GOOGLE_TRANSLATE_API_KEY = value;
}

function withoutGoogleTranslateApiKey(): void {
  delete process.env.GOOGLE_TRANSLATE_API_KEY;
}

function fetchUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

describe('TranslationService', () => {
  let service: TranslationService;
  let googleTranslateApiKeySnapshot: string | undefined;

  beforeEach(() => {
    googleTranslateApiKeySnapshot = process.env.GOOGLE_TRANSLATE_API_KEY;
    service = new TranslationService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    restoreGoogleTranslateApiKey(googleTranslateApiKeySnapshot);
  });

  it('translates own messages toward the viewer language', async () => {
    withoutGoogleTranslateApiKey();

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          responseData: { translatedText: 'Hello' },
        }),
    } as Response);

    const body = await service.localizeMessageBodyForViewer({
      body: 'Hola',
      senderId: 'user-1',
      viewerId: 'user-1',
      senderLanguage: 'es',
      viewerLanguage: 'en',
    });

    expect(body).toBe('Hello');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('uses English as the auto-source fallback for Russian viewers', async () => {
    withoutGoogleTranslateApiKey();

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          responseData: { translatedText: 'Привет' },
        }),
    } as Response);

    const body = await service.localizeMessageBodyForViewer({
      body: 'Hello',
      viewerLanguage: 'ru',
    });

    expect(body).toBe('Привет');
    expect(fetchUrl(fetchMock.mock.calls[0][0])).toContain('langpair=en%7Cru');
  });

  it('still localizes when sender preferred language matches viewer language', async () => {
    withoutGoogleTranslateApiKey();

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          responseData: { translatedText: 'Hola' },
        }),
    } as Response);

    const body = await service.localizeMessageBodyForViewer({
      body: 'Hello',
      senderId: 'user-1',
      viewerId: 'user-2',
      senderLanguage: 'en',
      viewerLanguage: 'es',
    });

    expect(body).toBe('Hola');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('translates incoming messages between supported languages', async () => {
    withoutGoogleTranslateApiKey();

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          responseData: { translatedText: 'Hola' },
        }),
    } as Response);

    const body = await service.localizeMessageBodyForViewer({
      body: 'Hello',
      senderId: 'user-1',
      viewerId: 'user-2',
      senderLanguage: 'en',
      viewerLanguage: 'es',
    });

    expect(body).toBe('Hola');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('localizes notification fields for the viewer language', async () => {
    withoutGoogleTranslateApiKey();

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          responseData: { translatedText: 'Recordatorio' },
        }),
    } as Response);

    const localized = await service.localizeNotificationFieldsForViewer({
      title: 'Shift reminder',
      message: 'Your shift is running',
      viewerLanguage: 'es',
    });

    expect(localized.title).toBe('Recordatorio');
    expect(localized.message).toBe('Recordatorio');
  });

  (hasGoogleTranslateApiKey ? it : it.skip)(
    'uses Google with format text and preserves plain apostrophes and ampersands',
    async () => {
      const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            data: {
              translations: [
                {
                  translatedText: 'Estoy bien y saludable',
                  detectedSourceLanguage: 'en',
                },
              ],
            },
          }),
      } as Response);

      const body = await service.localizeMessageBodyForViewer({
        body: "I'm fine & dandy",
        senderId: 'user-1',
        viewerId: 'user-2',
        senderLanguage: 'en',
        viewerLanguage: 'es',
      });

      expect(body).toBe('Estoy bien y saludable');
      expect(fetchMock).toHaveBeenCalled();
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      const rawBody = init.body;
      expect(typeof rawBody).toBe('string');
      const payload = JSON.parse(rawBody as string) as {
        format?: string;
        source?: string;
        target?: string;
      };
      expect(payload.format).toBe('text');
      expect(payload.source).toBeUndefined();
      expect(payload.target).toBe('es');
    },
  );

  it('keeps original text when Google detects the target language', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'test-key';

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          data: {
            translations: [
              {
                translatedText: 'Hola',
                detectedSourceLanguage: 'es',
              },
            ],
          },
        }),
    } as Response);

    const body = await service.localizeMessageBodyForViewer({
      body: 'Hola',
      senderId: 'user-1',
      viewerId: 'user-2',
      viewerLanguage: 'es',
    });

    expect(body).toBe('Hola');
  });

  it('normalizes AizaSy Google API key prefix before calling Google', async () => {
    const isolated = new TranslationService();
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AizaSyTESTKEY';

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          data: {
            translations: [
              {
                translatedText: 'Hola',
                detectedSourceLanguage: 'en',
              },
            ],
          },
        }),
    } as Response);

    const body = await isolated.localizeMessageBodyForViewer({
      body: 'Hello',
      viewerLanguage: 'es',
    });

    expect(body).toBe('Hola');
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain('AIzaSyTESTKEY');
    expect(url).not.toContain('AizaSy');
  });

  it('falls back to MyMemory after Google rejects the API key', async () => {
    const isolated = new TranslationService();
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyINVALID';

    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation((input) => {
        const url = fetchUrl(input);
        if (url.includes('translation.googleapis.com')) {
          return Promise.resolve({
            ok: false,
            status: 400,
            text: () =>
              Promise.resolve(
                JSON.stringify({
                  error: {
                    message: 'API key not valid. Please pass a valid API key.',
                    details: [{ reason: 'API_KEY_INVALID' }],
                  },
                }),
              ),
          } as Response);
        }

        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              responseData: { translatedText: 'Hola' },
            }),
        } as Response);
      });

    const first = await isolated.localizeMessageBodyForViewer({
      body: 'Hello',
      viewerLanguage: 'es',
    });
    const second = await isolated.localizeMessageBodyForViewer({
      body: 'Thanks',
      viewerLanguage: 'es',
    });

    expect(first).toBe('Hola');
    expect(second).toBe('Hola');
    const googleCalls = fetchMock.mock.calls.filter(([input]) =>
      fetchUrl(input).includes('translation.googleapis.com'),
    );
    expect(googleCalls).toHaveLength(1);
  });

  describe('translateMany time limit', () => {
    function hangingFetch(
      _input: Parameters<typeof fetch>[0],
      init?: RequestInit,
    ): Promise<Response> {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new Error('aborted')),
        );
      });
    }

    it('returns the original text when the provider is too slow', async () => {
      withoutGoogleTranslateApiKey();
      const fetchMock = jest
        .spyOn(global, 'fetch')
        .mockImplementation(hangingFetch);

      const startedAt = Date.now();
      const result = await service.translateMany(
        [
          { text: 'Welcome', from: 'en', to: 'es' },
          { text: 'Read the safety memo', from: 'en', to: 'es' },
        ],
        { timeoutMs: 50 },
      );

      expect(Date.now() - startedAt).toBeLessThan(1000);
      expect(fetchMock).toHaveBeenCalled();
      expect(result.get(service.cacheKey('en', 'es', 'Welcome'))).toBe(
        'Welcome',
      );
      expect(
        result.get(service.cacheKey('en', 'es', 'Read the safety memo')),
      ).toBe('Read the safety memo');
      const [, init] = fetchMock.mock.calls[0] as [unknown, RequestInit];
      expect(init?.signal?.aborted).toBe(true);
    });

    it('does not cache the timed-out fallback', async () => {
      withoutGoogleTranslateApiKey();
      jest.spyOn(global, 'fetch').mockImplementation(hangingFetch);
      await service.translateMany([{ text: 'Hello', from: 'en', to: 'es' }], {
        timeoutMs: 20,
      });

      jest.restoreAllMocks();
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({ responseData: { translatedText: 'Hola' } }),
      } as Response);

      const result = await service.translateMany([
        { text: 'Hello', from: 'en', to: 'es' },
      ]);
      expect(result.get(service.cacheKey('en', 'es', 'Hello'))).toBe('Hola');
    });

    it('keeps translations that finished before the deadline', async () => {
      withoutGoogleTranslateApiKey();
      jest.spyOn(global, 'fetch').mockImplementation((input, init) => {
        const url = new URL(fetchUrl(input));
        if (url.searchParams.get('q') === 'Fast') {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({ responseData: { translatedText: 'Rápido' } }),
          } as Response);
        }
        return hangingFetch(input, init);
      });

      const result = await service.translateMany(
        [
          { text: 'Slow', from: 'en', to: 'es' },
          { text: 'Fast', from: 'en', to: 'es' },
        ],
        { timeoutMs: 50 },
      );

      expect(result.get(service.cacheKey('en', 'es', 'Fast'))).toBe('Rápido');
      expect(result.get(service.cacheKey('en', 'es', 'Slow'))).toBe('Slow');
    });

    it('translates texts in parallel rather than one at a time', async () => {
      withoutGoogleTranslateApiKey();
      let inFlight = 0;
      let maxInFlight = 0;
      jest.spyOn(global, 'fetch').mockImplementation(async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        return {
          ok: true,
          json: () =>
            Promise.resolve({ responseData: { translatedText: 'Hola' } }),
        } as Response;
      });

      const result = await service.translateMany([
        { text: 'One', from: 'en', to: 'es' },
        { text: 'Two', from: 'en', to: 'es' },
        { text: 'Three', from: 'en', to: 'es' },
      ]);

      expect(maxInFlight).toBeGreaterThan(1);
      expect(result.get(service.cacheKey('en', 'es', 'Three'))).toBe('Hola');
    });
  });
});
