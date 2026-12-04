import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { listQueryValidationPipe } from '@common/pipes/list-query-validation.pipe';
import { VisitListQueryDto } from './visit-list-query.dto';

const queryMeta = { type: 'query' as const, metatype: VisitListQueryDto };

describe('VisitListQueryDto', () => {
  it('accepts the admin shifts list query, including status[]', async () => {
    const dto = (await listQueryValidationPipe.transform(
      {
        page: '1',
        limit: '9',
        sortColumn: 'createdAt',
        sortOrder: 'DESC',
        includeFormSubmissions: 'true',
        'columns[]': ['patient', 'startedAt', 'status'],
        'status[]': ['COMPLETED', 'RUNNING', 'APPROVED', 'REJECTED'],
      },
      queryMeta,
    )) as VisitListQueryDto;

    expect(dto).toBeInstanceOf(VisitListQueryDto);
    expect(dto.page).toBe(1);
    expect(dto.limit).toBe(9);
    expect(dto.includeFormSubmissions).toBe(true);
    expect(dto['status[]']).toEqual([
      'COMPLETED',
      'RUNNING',
      'APPROVED',
      'REJECTED',
    ]);
  });

  it('accepts dsp, client, and classification filters as a string or a list', async () => {
    const dto = (await listQueryValidationPipe.transform(
      {
        'dspId[]': '11111111-1111-4111-8111-111111111111',
        'clientId[]': ['22222222-2222-4222-8222-222222222222'],
        'classification[]': 'NA',
        dspId: '33333333-3333-4333-8333-333333333333',
        clientId: ['44444444-4444-4444-8444-444444444444'],
      },
      queryMeta,
    )) as VisitListQueryDto;

    expect(dto['dspId[]']).toEqual(['11111111-1111-4111-8111-111111111111']);
    expect(dto['clientId[]']).toEqual(['22222222-2222-4222-8222-222222222222']);
    expect(dto['classification[]']).toEqual(['NA']);
    expect(dto.dspId).toEqual(['33333333-3333-4333-8333-333333333333']);
    expect(dto.clientId).toEqual(['44444444-4444-4444-8444-444444444444']);
  });

  it('still rejects query keys the list endpoint does not declare', async () => {
    try {
      await listQueryValidationPipe.transform(
        { sortColumn: 'createdAt', dropTable: 'visits' },
        queryMeta,
      );
      throw new Error('expected validation to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      const body = (error as BadRequestException).getResponse();
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      expect(text).toMatch(/dropTable should not exist/);
    }
  });
});
