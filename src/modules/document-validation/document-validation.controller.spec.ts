import { DECORATOR_ROLES_KEY, Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { DocumentValidationController } from './document-validation.controller';
import { DocumentValidationService } from './document-validation.service';
import {
  DocumentValidationReviewDecision,
  DocumentValidationVerdict,
} from './document-validation.types';
import {
  DOCUMENT_VALIDATION_AI_AUDIT_CRON,
  DOCUMENT_VALIDATION_BOT_CRON,
} from './document-validation.scheduler';
import { parseAiCategoryReview } from './document-validation-ai.reviewer';

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const admin = {
  id: '00000000-0000-4000-8000-000000000002',
  org_id: ORG_ID,
  role: Roles.ADMIN,
} as AuthTokenPayload;

describe('DocumentValidationController', () => {
  const service = {
    listFindings: jest.fn(),
    reviewFinding: jest.fn(),
    listRuns: jest.fn(),
    startBotRun: jest.fn(),
    startAiAudit: jest.fn(),
  };
  const controller = new DocumentValidationController(
    service as unknown as DocumentValidationService,
  );

  beforeEach(() => jest.clearAllMocks());

  /* Reflect.getMetadata reads Nest SetMetadata on the handler function. */
  /* eslint-disable @typescript-eslint/unbound-method */
  it.each([
    ['listFindings', DocumentValidationController.prototype.listFindings],
    ['reviewFinding', DocumentValidationController.prototype.reviewFinding],
    ['listRuns', DocumentValidationController.prototype.listRuns],
    ['startBotRun', DocumentValidationController.prototype.startBotRun],
    ['startAiAudit', DocumentValidationController.prototype.startAiAudit],
  ])('restricts %s to ADMIN and SUPERADMIN', (_name, handler) => {
    expect(Reflect.getMetadata(DECORATOR_ROLES_KEY, handler)).toEqual([
      Roles.ADMIN,
      Roles.SUPERADMIN,
    ]);
  });
  /* eslint-enable @typescript-eslint/unbound-method */

  it('scopes review to the caller org and user', async () => {
    const dto = { decision: DocumentValidationReviewDecision.DISMISSED };
    await controller.reviewFinding(admin, 'finding-1', dto);
    expect(service.reviewFinding).toHaveBeenCalledWith(
      'finding-1',
      ORG_ID,
      admin.id,
      dto,
    );
  });

  it('scopes findings to the caller org', async () => {
    await controller.listFindings(admin, {});
    expect(service.listFindings).toHaveBeenCalledWith(ORG_ID, {});
  });
});

describe('document validation schedules', () => {
  it('runs the bot weekly and the AI audit monthly', () => {
    expect(DOCUMENT_VALIDATION_BOT_CRON).toBe('0 2 * * 0');
    expect(DOCUMENT_VALIDATION_AI_AUDIT_CRON).toBe('0 3 1 * *');
  });
});

describe('parseAiCategoryReview', () => {
  it('reads JSON wrapped in a code fence', () => {
    expect(
      parseAiCategoryReview(
        '```json\n{"verdict":"mismatch","reason":"Looks like a med list."}\n```',
      ),
    ).toEqual({
      verdict: DocumentValidationVerdict.MISMATCH,
      reason: 'Looks like a med list.',
    });
  });

  it('rejects unknown verdicts and non-JSON replies', () => {
    expect(() => parseAiCategoryReview('{"verdict":"maybe"}')).toThrow();
    expect(() => parseAiCategoryReview('I think it matches')).toThrow();
  });
});
