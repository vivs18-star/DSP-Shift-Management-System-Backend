import 'dotenv/config';

import { SpeechService } from './speech.service';

function restoreGoogleApiKey(value: string | undefined): void {
  if (value === undefined) {
    delete process.env.GOOGLE_TRANSLATE_API_KEY;
    return;
  }

  process.env.GOOGLE_TRANSLATE_API_KEY = value;
}

function withoutGoogleApiKey(): void {
  delete process.env.GOOGLE_TRANSLATE_API_KEY;
}

describe('SpeechService', () => {
  const service = new SpeechService();
  let googleApiKeySnapshot: string | undefined;

  beforeEach(() => {
    googleApiKeySnapshot = process.env.GOOGLE_TRANSLATE_API_KEY;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    restoreGoogleApiKey(googleApiKeySnapshot);
  });

  it('reports unavailable when API key is missing', () => {
    withoutGoogleApiKey();
    expect(service.isConfigured()).toBe(false);
  });

  it('recognizes audio with automatic punctuation enabled', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'test-key';

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          results: [
            {
              alternatives: [
                {
                  transcript: 'Hello, world.',
                  confidence: 0.95,
                },
              ],
            },
          ],
        }),
    } as Response);

    const result = await service.recognize({
      audioBase64: 'dGVzdA==',
      languageCode: 'en-US',
    });

    expect(result).toEqual({
      transcript: 'Hello, world.',
      confidence: 0.95,
    });

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('speech.googleapis.com');
    expect(options.body).toContain('enableAutomaticPunctuation');
    expect(options.body).toContain('en-US');
    expect(options.body).not.toContain('sampleRateHertz');
  });

  it('joins every Google result transcript, not only the first', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'test-key';

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          results: [
            { alternatives: [{ transcript: 'Hello, world.' }] },
            { alternatives: [{ transcript: 'How are you?' }] },
          ],
        }),
    } as Response);

    const result = await service.recognize({ audioBase64: 'dGVzdA==' });
    expect(result.transcript).toBe('Hello, world. How are you?');
  });

  it('returns empty transcript when Google has no results', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'test-key';

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ results: [] }),
    } as Response);

    const result = await service.recognize({ audioBase64: 'dGVzdA==' });
    expect(result).toEqual({ transcript: '' });
  });

  it('throws when audio chunk is too large', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'test-key';
    const huge = 'A'.repeat(3 * 1024 * 1024);

    await expect(service.recognize({ audioBase64: huge })).rejects.toThrow(
      'Audio chunk too large',
    );
  });
});
