/**
 * Issue #1289: QA's checks on POST /api/training/tts after the CORS fix.
 * Boots the real controller, the real TrainingTtsService (Google is stubbed
 * through `fetch`), the app's global ValidationPipe and CORS options, as
 * main.ts does. The JWT guard is replaced by one that only checks for a
 * bearer token, so no database or real Google key is needed.
 */
import {
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { AllExceptionFilter } from '@common/filters/all-exceptions.filter';
import { ResponseInterceptor } from '@common/interceptors/response.interceptor';
import { buildCorsOptions } from '../../config/cors.config';
import { HealthController } from '../health/health.controller';
import { TrainingTtsController } from './training-tts.controller';
import { TrainingTtsService } from './training-tts.service';

const TESTING_ORIGIN = 'https://testing.unitydsp.com';

const testingEnv = {
  NODE_ENV: 'production',
  FRONTEND_BASE_URL: 'https://d28h7ywkjusbqt.cloudfront.net',
  BRANCH_NAME: 'testing',
} as NodeJS.ProcessEnv;

describe('POST /api/training/tts QA checks (issue #1289)', () => {
  let app: INestApplication<App>;
  let keySnapshot: string | undefined;
  let fetchMock: jest.SpyInstance;

  beforeEach(async () => {
    keySnapshot = process.env.GOOGLE_TRANSLATE_API_KEY;
    process.env.GOOGLE_TRANSLATE_API_KEY = 'AIzaSyTESTKEY';
    fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ audioContent: 'ZmFrZS1tcDM=' }),
    } as Response);

    const moduleRef = await Test.createTestingModule({
      controllers: [TrainingTtsController, HealthController],
      providers: [TrainingTtsService],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context
            .switchToHttp()
            .getRequest<{ headers: Record<string, string | undefined> }>();
          if (!req.headers.authorization?.startsWith('Bearer ')) {
            throw new UnauthorizedException();
          }
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.enableCors(buildCorsOptions(testingEnv));
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.setGlobalPrefix('api');
    // Same envelope and error filter as main.ts, so the bodies asserted here
    // are the ones QA sees (`data.*` on success, `code` on errors).
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalFilters(
      new AllExceptionFilter({
        warn: jest.fn(),
        error: jest.fn(),
        log: jest.fn(),
      } as never),
    );
    await app.init();
  });

  afterEach(async () => {
    if (app) await app.close();
    jest.restoreAllMocks();
    if (keySnapshot === undefined) {
      delete process.env.GOOGLE_TRANSLATE_API_KEY;
    } else {
      process.env.GOOGLE_TRANSLATE_API_KEY = keySnapshot;
    }
  });

  it('signed in: returns 201 with audioContent and mimeType', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Origin', TESTING_ORIGIN)
      .set('Authorization', 'Bearer test')
      .send({ text: 'Welcome to DSP training', gender: 'female' });

    expect(res.status).toBe(201);
    expect(res.headers['access-control-allow-origin']).toBe(TESTING_ORIGIN);
    expect(res.body.data).toMatchObject({
      audioContent: 'ZmFrZS1tcDM=',
      mimeType: 'audio/mpeg',
    });
  });

  it('signed in without gender: defaults to the female voice', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Authorization', 'Bearer test')
      .send({ text: 'Welcome to DSP training' });

    expect(res.status).toBe(201);
    expect(res.body.data.voice).toBe('en-US-Chirp3-HD-Aoede');
  });

  it('signed out: refuses with 401 without calling Google', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Origin', TESTING_ORIGIN)
      .send({ text: 'Welcome to DSP training', gender: 'female' });

    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['empty', ''],
    ['whitespace-only', '   '],
  ])('refuses %s text with 400', async (_label, text) => {
    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Authorization', 'Bearer test')
      .send({ text, gender: 'female' });

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses empty text with 400 even when no Google key is configured', async () => {
    delete process.env.GOOGLE_TRANSLATE_API_KEY;

    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Authorization', 'Bearer test')
      .send({ text: '', gender: 'female' });

    expect(res.status).toBe(400);
  });

  it('refuses a missing text with 400', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Authorization', 'Bearer test')
      .send({ gender: 'female' });

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signed in, Google rejects the key: 503 TRAINING_TTS_REJECTED with the remediation', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: () =>
        Promise.resolve({
          error: {
            message: 'Permission denied on the service.',
            status: 'PERMISSION_DENIED',
          },
        }),
    } as Response);

    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Origin', TESTING_ORIGIN)
      .set('Authorization', 'Bearer test')
      .send({ text: 'Welcome to DSP training', gender: 'female' });

    expect(res.status).toBe(503);
    expect(res.headers['access-control-allow-origin']).toBe(TESTING_ORIGIN);
    expect(res.body).toMatchObject({
      success: false,
      code: 'TRAINING_TTS_REJECTED',
      remediation: TrainingTtsService.REJECTED_REMEDIATION,
    });
    expect(res.body.remediation).toContain('Cloud Text-to-Speech API');
  });

  it('signed in, no key configured: 503 TRAINING_TTS_NOT_CONFIGURED with the remediation', async () => {
    delete process.env.GOOGLE_TRANSLATE_API_KEY;

    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Authorization', 'Bearer test')
      .send({ text: 'Welcome to DSP training', gender: 'female' });

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      success: false,
      code: 'TRAINING_TTS_NOT_CONFIGURED',
      remediation: TrainingTtsService.NOT_CONFIGURED_REMEDIATION,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('GET /api/health still works (status is nested under data)', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .set('Origin', TESTING_ORIGIN);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
  });
});
