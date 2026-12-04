import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateEmergencyPlanDto,
  UpdateEmergencyPlanDto,
} from './emergency-plan.dto';
import {
  EmergencyPlanScope,
  EmergencyPlanSourceType,
} from '../entities/emergency-plan.entity';

const SUB_ID = '11111111-1111-4111-8111-111111111111';
const FILE_ID = '22222222-2222-4222-8222-222222222222';
const CLIENT_A = '33333333-3333-4333-8333-333333333333';

describe('CreateEmergencyPlanDto', () => {
  const validateDto = async (plain: object) =>
    validate(plainToInstance(CreateEmergencyPlanDto, plain));

  it('requires formSubmissionId for FORM', async () => {
    const errors = await validateDto({
      name: 'Plan',
      scope: EmergencyPlanScope.GLOBAL,
      sourceType: EmergencyPlanSourceType.FORM,
    });
    expect(errors.some((e) => e.property === 'formSubmissionId')).toBe(true);
  });

  it('requires fileId for DOCUMENT', async () => {
    const errors = await validateDto({
      name: 'Plan',
      scope: EmergencyPlanScope.GLOBAL,
      sourceType: EmergencyPlanSourceType.DOCUMENT,
    });
    expect(errors.some((e) => e.property === 'fileId')).toBe(true);
  });

  it('rejects invalid scope enum', async () => {
    const errors = await validateDto({
      name: 'Plan',
      scope: 'EVERYONE',
      sourceType: EmergencyPlanSourceType.FORM,
      formSubmissionId: SUB_ID,
    });
    expect(errors.some((e) => e.property === 'scope')).toBe(true);
  });

  it('rejects non-uuid clientIds', async () => {
    const errors = await validateDto({
      name: 'Plan',
      scope: EmergencyPlanScope.CLIENTS,
      clientIds: ['not-a-uuid'],
      sourceType: EmergencyPlanSourceType.FORM,
      formSubmissionId: SUB_ID,
    });
    expect(errors.some((e) => e.property === 'clientIds')).toBe(true);
  });

  it('accepts valid FORM payload', async () => {
    const errors = await validateDto({
      name: 'Plan',
      scope: EmergencyPlanScope.CLIENTS,
      clientIds: [CLIENT_A],
      sourceType: EmergencyPlanSourceType.FORM,
      formSubmissionId: SUB_ID,
    });
    expect(errors).toHaveLength(0);
  });

  it('accepts valid DOCUMENT payload', async () => {
    const errors = await validateDto({
      name: 'Plan',
      scope: EmergencyPlanScope.GLOBAL,
      sourceType: EmergencyPlanSourceType.DOCUMENT,
      fileId: FILE_ID,
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects name longer than 255', async () => {
    const errors = await validateDto({
      name: 'x'.repeat(256),
      scope: EmergencyPlanScope.GLOBAL,
      sourceType: EmergencyPlanSourceType.DOCUMENT,
      fileId: FILE_ID,
    });
    expect(errors.some((e) => e.property === 'name')).toBe(true);
  });
});

describe('UpdateEmergencyPlanDto', () => {
  it('allows empty body', async () => {
    const errors = await validate(plainToInstance(UpdateEmergencyPlanDto, {}));
    expect(errors).toHaveLength(0);
  });
});
