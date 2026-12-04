import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { TrainingTtsService } from './training-tts.service';

function fetchUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

function fetchBody(init: RequestInit | undefined): string {
  const body = init?.body;
  if (typeof body !== 'string') {
    throw new Error('expected string fetch body');
  }
  return body;
}

describe('TrainingTtsService', () => {
  let service: TrainingTtsService;
  let translateKeySnapshot: string | undefined;

  beforeEach(() => {
    translateKeySnapshot = process.env.GOOGLE_TRANSLATE_API_KEY;
    delete process.env.GOOGLE_TRANSLATE_API_KEY;
    service = new TrainingTtsService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (translateKeySnapshot === undefined) {
      delete process.env.GOOGLE_TRANSLATE_API_KEY;
    } else {
      process.env.GOOGLE_TRANSLATE_API_KEY = translateKeySnapshot;
    }
  });

  it('throws when GOOGLE_TRANSLATE_API_KEY is not configured', async () => {
    await expect(
      service.synthesize({
        text: 'Welcome to DSP training.',
        gender: 'female',
        language: 'en',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('synthesizes English female Chirp 3 HD audio and caches the result', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyTESTKEY';
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ audioContent: 'ZmFrZS1tcDM=' }),
    } as Response);

    const first = await service.synthesize({
      text: 'Welcome to DSP training.',
      gender: 'female',
      language: 'en',
    });
    const second = await service.synthesize({
      text: 'Welcome to DSP training.',
      gender: 'female',
      language: 'en',
    });

    expect(first).toEqual({
      audioContent: 'ZmFrZS1tcDM=',
      mimeType: 'audio/mpeg',
      voice: 'en-US-Chirp3-HD-Aoede',
    });
    expect(second.audioContent).toBe(first.audioContent);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(fetchUrl(url)).toContain('texttospeech.googleapis.com');
    expect(JSON.parse(fetchBody(init))).toMatchObject({
      input: { text: 'Welcome to DSP training.' },
      voice: { languageCode: 'en-US', name: 'en-US-Chirp3-HD-Aoede' },
      audioConfig: { audioEncoding: 'MP3' },
    });
  });

  it('uses Spanish male Chirp 3 HD when language is es', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyTESTKEY';
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ audioContent: 'ZXMtbWFsZQ==' }),
    } as Response);

    const result = await service.synthesize({
      text: 'Bienvenido.',
      gender: 'male',
      language: 'es',
    });

    expect(result.voice).toBe('es-US-Chirp3-HD-Charon');
    const body = JSON.parse(fetchBody(fetchMock.mock.calls[0][1]));
    expect(body.voice).toEqual({
      languageCode: 'es-US',
      name: 'es-US-Chirp3-HD-Charon',
    });
  });

  it('uses a Russian female voice when language is ru', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyTESTKEY';
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ audioContent: 'cnUtZmVtYWxl' }),
    } as Response);

    const result = await service.synthesize({
      text: 'Добро пожаловать.',
      gender: 'female',
      language: 'ru',
    });

    expect(result.voice).toBe('ru-RU-Wavenet-A');
    const body = JSON.parse(fetchBody(fetchMock.mock.calls[0][1]));
    expect(body.voice).toEqual({
      languageCode: 'ru-RU',
      name: 'ru-RU-Wavenet-A',
    });
  });

  it('falls back to Studio when Chirp 3 HD is not available', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyTESTKEY';
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation((input, init) => {
        expect(fetchUrl(input)).toContain('texttospeech.googleapis.com');
        const payload = JSON.parse(fetchBody(init)) as {
          voice?: { name?: string };
        };
        if (payload.voice?.name === 'en-US-Chirp3-HD-Aoede') {
          return Promise.resolve({
            ok: false,
            status: 400,
            json: () =>
              Promise.resolve({
                error: {
                  message: 'Invalid voice. Voice does not exist.',
                  status: 'INVALID_ARGUMENT',
                },
              }),
          } as Response);
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ audioContent: 'c3R1ZGlv' }),
        } as Response);
      });

    const result = await service.synthesize({
      text: 'Welcome to DSP training.',
      gender: 'female',
      language: 'en',
    });

    expect(result.voice).toBe('en-US-Studio-O');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fixes an AizaSy typo on GOOGLE_TRANSLATE_API_KEY', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AizaSyTRANSLATEKEY';
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ audioContent: 'YQ==' }),
    } as Response);

    await service.synthesize({
      text: 'Hello',
      gender: 'male',
      language: 'en',
    });

    expect(fetchUrl(fetchMock.mock.calls[0][0])).toContain(
      encodeURIComponent('AIzaSyTRANSLATEKEY'),
    );
  });

  it('stops calling Google after the API key is rejected', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyINVALID';
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 403,
      json: () =>
        Promise.resolve({
          error: {
            message: 'Cloud Text-to-Speech API has not been used in project X',
            status: 'PERMISSION_DENIED',
          },
        }),
    } as Response);

    await expect(
      service.synthesize({
        text: 'Hello',
        gender: 'female',
        language: 'en',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    await expect(
      service.synthesize({
        text: 'Hello again',
        gender: 'female',
        language: 'en',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tries Google again once GOOGLE_TRANSLATE_API_KEY is replaced after a rejection', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyINVALID';
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: () =>
          Promise.resolve({
            error: {
              message: 'API key not valid',
              status: 'PERMISSION_DENIED',
            },
          }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ audioContent: 'b2s=' }),
      } as Response);

    await expect(
      service.synthesize({ text: 'Hello', gender: 'female', language: 'en' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyFIXED';
    const result = await service.synthesize({
      text: 'Hello',
      gender: 'female',
      language: 'en',
    });

    expect(result.audioContent).toBe('b2s=');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refuses empty text with BadRequest without calling Google', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyTESTKEY';
    const fetchMock = jest.spyOn(global, 'fetch');

    await expect(
      service.synthesize({ text: '   ', gender: 'female', language: 'en' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
