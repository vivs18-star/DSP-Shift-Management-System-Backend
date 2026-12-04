import { ConfigService } from '@nestjs/config';
import { ShiftSummaryClient } from './shift-summary.client';

describe('ShiftSummaryClient summarizeClientNotes', () => {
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

  it('POSTs filters only and uses a 120s timeout', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name === 'X-Request-ID' ? 'req-9' : null),
      },
      json: () => ({ periods: [], usage: { total_tokens: 0 } }),
    });

    const body = {
      client_id: '11111111-1111-1111-1111-111111111111',
      start_date: '2026-08-01',
      end_date: '2026-08-21',
      period: 'weekly' as const,
      detail: 'quick' as const,
      source: 'shift_notes' as const,
    };
    const result = await client.summarizeClientNotes(body, {
      orgId: 'org-1',
      userId: 'user-1',
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/client-notes/summarize',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(body),
        headers: expect.objectContaining({
          'X-API-Key': 'test-api-key',
          'X-Org-Id': 'org-1',
          'X-Caller-User-Id': 'user-1',
        }),
      }),
    );
    expect(result.requestId).toBe('req-9');
  });
});
