/**
 * Issue #1279 (frontend #1011): the client screens of the testing web app
 * call GET /api/patient (list, with columns[]) and GET /api/patient/:id.
 * Boots the real PatientController with the app's global CORS options and
 * exception filter (as main.ts does) and checks over HTTP that:
 * - the preflight and the responses (including error responses) carry the
 *   CORS headers for the testing origins;
 * - GET /api/patient/:id with an id that is not a UUID answers 404
 *   "Patient not found" instead of a 400 database error.
 * Guards and collaborators are stubbed, so no database is needed.
 */
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { QueryFailedError } from 'typeorm';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { AllExceptionFilter } from '@common/filters/all-exceptions.filter';
import { AppLogger } from '@common/logger/app.logger';
import { Roles } from '@common/constants';
import { RemindersService } from '@modules/reminders/reminders.service';
import { FilesService } from '@modules/files/files.service';
import { buildCorsOptions } from '../../config/cors.config';
import { PatientController } from './patient.controller';
import { PatientService } from './patient.service';
import { PatientHoursService } from './patient-hours.service';
import { PatientMilesService } from './patient-miles.service';
import { ClientRelationsCallService } from './client-relations-call.service';
import { ShiftFormDispatchService } from './shift-form-dispatch.service';
import { ClientAuditExportService } from './client-audit-export.service';
import { ClientDocumentPrefillService } from './client-document-prefill.service';

const TESTING_ORIGINS = [
  'https://testing.unitydsp.com',
  'https://testing.unitydsp.org',
  'https://d28h7ywkjusbqt.cloudfront.net',
];

// The testing task definition: NODE_ENV=production, one CloudFront URL in
// FRONTEND_BASE_URL, BRANCH_NAME=testing from the Docker image.
const testingEnv = {
  NODE_ENV: 'production',
  FRONTEND_BASE_URL: 'https://d28h7ywkjusbqt.cloudfront.net',
  BRANCH_NAME: 'testing',
} as NodeJS.ProcessEnv;

const authUser = {
  id: '11111111-1111-4111-8111-111111111111',
  org_id: '22222222-2222-4222-8222-222222222222',
  role: Roles.ADMIN,
};

describe('Client data requests from the testing web app (issue #1279)', () => {
  let app: INestApplication<App>;
  let patientRepository: { findOne: jest.Mock };
  let findByOrgId: jest.Mock;

  beforeEach(async () => {
    // Postgres rejects a non-UUID id cast; without the UUID check this
    // surfaced as a 400 "Database error".
    patientRepository = {
      findOne: jest.fn(() =>
        Promise.reject(
          new QueryFailedError(
            'SELECT ...',
            [],
            new Error('invalid input syntax for type uuid: "abc"'),
          ),
        ),
      ),
    };
    findByOrgId = jest.fn(() =>
      Promise.resolve({ status: 'success', data: [], total: 0 }),
    );

    const patientService = Object.create(PatientService.prototype) as Record<
      string,
      unknown
    >;
    patientService.patientRepository = patientRepository;
    patientService.findByOrgId = findByOrgId;

    const allowWithUser = {
      canActivate: (ctx: ExecutionContext) => {
        ctx.switchToHttp().getRequest<{ user?: unknown }>().user = authUser;
        return true;
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [PatientController],
      providers: [
        { provide: PatientService, useValue: patientService },
        { provide: RemindersService, useValue: {} },
        { provide: FilesService, useValue: {} },
        { provide: PatientHoursService, useValue: {} },
        { provide: PatientMilesService, useValue: {} },
        { provide: ClientRelationsCallService, useValue: {} },
        { provide: ShiftFormDispatchService, useValue: {} },
        { provide: ClientAuditExportService, useValue: {} },
        { provide: ClientDocumentPrefillService, useValue: {} },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(allowWithUser)
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
      verbose: jest.fn(),
    } as unknown as AppLogger;

    app = moduleRef.createNestApplication();
    app.enableCors(buildCorsOptions(testingEnv));
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new AllExceptionFilter(logger));
    await app.init();
  });

  afterEach(async () => {
    if (app) await app.close();
  });

  it.each(TESTING_ORIGINS)(
    'answers the GET /api/patient/:id preflight from %s',
    async (origin) => {
      const res = await request(app.getHttpServer())
        .options('/api/patient/33333333-3333-4333-8333-333333333333')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'GET')
        .set(
          'Access-Control-Request-Headers',
          'authorization,content-type,x-timezone,sentry-trace,baggage',
        );

      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(String(res.headers['access-control-allow-methods'])).toContain(
        'GET',
      );
      const headers = String(
        res.headers['access-control-allow-headers'],
      ).toLowerCase();
      expect(headers).toContain('authorization');
      expect(headers).toContain('x-timezone');
    },
  );

  it('returns the CORS headers on the client list with columns[]', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/patient')
      .query('columns[]=firstName&columns[]=lastName&page=1&limit=10')
      .set('Origin', TESTING_ORIGINS[0])
      .set('Authorization', 'Bearer test');

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(TESTING_ORIGINS[0]);
    expect(findByOrgId).toHaveBeenCalled();
  });

  it('answers 404 "Patient not found" for a non-UUID id, with CORS headers', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/patient/not-a-uuid')
      .set('Origin', TESTING_ORIGINS[0])
      .set('Authorization', 'Bearer test');

    expect(res.status).toBe(404);
    expect((res.body as { message?: string }).message).toBe(
      'Patient not found',
    );
    expect(res.headers['access-control-allow-origin']).toBe(TESTING_ORIGINS[0]);
    expect(patientRepository.findOne).not.toHaveBeenCalled();
  });

  it('answers 404 "Patient not found" for a UUID that matches no client', async () => {
    patientRepository.findOne.mockResolvedValueOnce(null);

    const res = await request(app.getHttpServer())
      .get('/api/patient/33333333-3333-4333-8333-333333333333')
      .set('Origin', TESTING_ORIGINS[1])
      .set('Authorization', 'Bearer test');

    expect(res.status).toBe(404);
    expect((res.body as { message?: string }).message).toBe(
      'Patient not found',
    );
    expect(res.headers['access-control-allow-origin']).toBe(TESTING_ORIGINS[1]);
  });
});
