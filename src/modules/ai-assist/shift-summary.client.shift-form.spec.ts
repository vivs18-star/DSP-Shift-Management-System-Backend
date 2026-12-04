import { ConfigService } from '@nestjs/config';
import { ShiftSummaryClient } from './shift-summary.client';

describe('ShiftSummaryClient extractShiftForm', () => {
  const originalFetch = global.fetch;
  let configService: { get: jest.Mock };
  let client: ShiftSummaryClient;

  beforeEach(() => {
    configService = {
      get: jest.fn((key: string) => {
        switch (key) {
          case 'shiftSummary.baseUrl':
            return 'http://localhost:8000';
          case 'shiftSummary.apiKey':
            return 'test-api-key';
          case 'shiftSummary.requireOrgId':
            return true;
          case 'shiftSummary.timeoutMs':
            return 30000;
          default:
            return undefined;
        }
      }),
    };
    client = new ShiftSummaryClient(configService as unknown as ConfigService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('POSTs multipart PDF and definition to shift-forms/extract', async () => {
    const mockResponse = {
      schema_version: '2.0',
      dsp_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      client_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      summary: {
        page_count: 1,
        definition_hash: 'hash-1',
        review_required: false,
        warnings: [],
      },
      fields: [
        {
          key: 'date',
          value: '2026-09-08',
          values: null,
          state: 'observed',
          confidence: 0.95,
          source: 'handwritten',
        },
      ],
      usage: { total_tokens: 42 },
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name === 'X-Request-ID' ? 'req-sf' : null),
      },
      json: () => mockResponse,
    });

    const definition = {
      schema_version: '2.0' as const,
      dsp_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      client_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      definition_hash: 'hash-1',
      fields: [
        {
          key: 'date',
          label: 'Effective Date / Date of Form',
          section: 'timing' as const,
          value_type: 'date' as const,
          required: true,
        },
      ],
    };

    const result = await client.extractShiftForm(
      Buffer.from('%PDF-test'),
      'completed-shift.pdf',
      definition,
      { orgId: 'org-1', userId: 'user-1' },
    );

    expect(result.requestId).toBe('req-sf');
    expect(result.data.fields[0].key).toBe('date');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/shift-forms/extract',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-API-Key': 'test-api-key',
          'X-Org-Id': 'org-1',
          'X-Caller-User-Id': 'user-1',
        }),
      }),
    );

    const init = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(init.headers['Content-Type']).toBeUndefined();
    expect(init.body).toBeInstanceOf(FormData);
  });
});
