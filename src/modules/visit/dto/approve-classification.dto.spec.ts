import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ApproveMileageDto } from './approve-mileage.dto';
import { ApproveVisitDto } from './approve-visit.dto';

describe('eXPRES approval DTOs', () => {
  it('accepts only service classifications for visit approval', async () => {
    await expect(
      validate(plainToInstance(ApproveVisitDto, { classification: 'R3' })),
    ).resolves.toHaveLength(0);
    await expect(
      validate(plainToInstance(ApproveVisitDto, {})),
    ).resolves.toHaveLength(0);
    await expect(
      validate(plainToInstance(ApproveVisitDto, { classification: 'WE' })),
    ).resolves.not.toHaveLength(0);
  });

  it('accepts only mileage classifications for mileage approval', async () => {
    await expect(
      validate(plainToInstance(ApproveMileageDto, { classification: 'WD' })),
    ).resolves.toHaveLength(0);
    await expect(
      validate(plainToInstance(ApproveMileageDto, { classification: 'NA' })),
    ).resolves.not.toHaveLength(0);
  });
});
