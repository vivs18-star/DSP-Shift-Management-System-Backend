import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { eXPRESExportQueryDto } from './eXPRES-export-query.dto';

describe('eXPRESExportQueryDto', () => {
  it('accepts qs-parsed clientId and dspId arrays', async () => {
    const dto = plainToInstance(eXPRESExportQueryDto, {
      clientId: '11111111-1111-4111-8111-111111111111',
      dspId: ['22222222-2222-4222-8222-222222222222'],
      startDate: '2026-08-01',
      endDate: '2026-08-27',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
    expect(dto.clientId).toEqual(['11111111-1111-4111-8111-111111111111']);
    expect(dto.dspId).toEqual(['22222222-2222-4222-8222-222222222222']);
  });

  it('accepts bracket query keys used by the frontend', async () => {
    const dto = plainToInstance(eXPRESExportQueryDto, {
      'clientId[]': ['11111111-1111-4111-8111-111111111111'],
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
    expect(dto['clientId[]']).toEqual(['11111111-1111-4111-8111-111111111111']);
  });
});
