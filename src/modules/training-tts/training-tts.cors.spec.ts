/**
 * Issue #1276: the guide audio request (POST /api/training/tts) from
 * https://testing.unitydsp.com was blocked by CORS. Boots the real controller
 * with the app's global CORS options (as main.ts does) and checks the
 * preflight and the actual request over HTTP. The service and the JWT guard
 * are stubbed, so no database or Google key is needed.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { buildCorsOptions } from '../../config/cors.config';
import { TrainingTtsController } from './training-tts.controller';
import { TrainingTtsService } from './training-tts.service';

const TESTING_ORIGIN = 'https://testing.unitydsp.com';

// The testing task definition: NODE_ENV=production, one CloudFront URL in
// FRONTEND_BASE_URL, BRANCH_NAME=testing from the Docker image.
const testingEnv = {
  NODE_ENV: 'production',
  FRONTEND_BASE_URL: 'https://d28h7ywkjusbqt.cloudfront.net',
  BRANCH_NAME: 'testing',
} as NodeJS.ProcessEnv;

describe('CORS on /api/training/tts (issue #1276)', () => {
  let app: INestApplication<App>;

  const trainingTtsService = {
    synthesize: jest.fn(() =>
      Promise.resolve({
        audioContent: 'AAAA',
        mimeType: 'audio/mpeg',
        voice: 'en-US-Chirp3-HD-Aoede',
      }),
    ),
  };

  const boot = async (env: NodeJS.ProcessEnv) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TrainingTtsController],
      providers: [{ provide: TrainingTtsService, useValue: trainingTtsService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.enableCors(buildCorsOptions(env));
    app.setGlobalPrefix('api');
    await app.init();
  };

  afterEach(async () => {
    if (app) await app.close();
  });

  it('answers the preflight from testing.unitydsp.com with 204 and the CORS headers', async () => {
    await boot(testingEnv);

    const res = await request(app.getHttpServer())
      .options('/api/training/tts')
      .set('Origin', TESTING_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set(
        'Access-Control-Request-Headers',
        'authorization,content-type,accept-language',
      );

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(TESTING_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const methods = String(res.headers['access-control-allow-methods']);
    expect(methods).toContain('POST');
    expect(methods).toContain('OPTIONS');
    const headers = String(
      res.headers['access-control-allow-headers'],
    ).toLowerCase();
    expect(headers).toContain('authorization');
    expect(headers).toContain('content-type');
    expect(headers).toContain('accept-language');
    expect(res.headers['access-control-max-age']).toBe('600');
  });

  it('returns Access-Control-Allow-Origin on the POST itself', async () => {
    await boot(testingEnv);

    const res = await request(app.getHttpServer())
      .post('/api/training/tts')
      .set('Origin', TESTING_ORIGIN)
      .set('Authorization', 'Bearer test')
      .send({ text: 'Welcome to DSP training', gender: 'female' });

    expect(res.status).toBe(201);
    expect(res.headers['access-control-allow-origin']).toBe(TESTING_ORIGIN);
  });

  it('does not allow an unknown origin', async () => {
    await boot(testingEnv);

    const res = await request(app.getHttpServer())
      .options('/api/training/tts')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
