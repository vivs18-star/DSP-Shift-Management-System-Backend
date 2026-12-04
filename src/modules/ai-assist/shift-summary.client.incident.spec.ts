import { ConfigService } from '@nestjs/config';
import { ShiftSummaryClient } from './shift-summary.client';

describe('ShiftSummaryClient detectIncident', () => {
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

  it('POSTs to /api/v1/incident/detect with shift id and auth headers', async () => {
    const mockResponse = {
      incident_detected: true,
      incident_severity: 'high',
      confidence: 0.95,
      incident_type: ['fall'],
      incident_summary: 'Client fell in bathroom.',
      recommended_admin_review: true,
      suggested_next_step: 'Review immediately',
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name === 'X-Request-ID' ? 'req-123' : null),
      },
      json: () => mockResponse,
    });

    const result = await client.detectIncident('visit-uuid', {
      orgId: 'org-1',
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/incident/detect',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'X-API-Key': 'test-api-key',
          'X-Org-Id': 'org-1',
        }),
        body: JSON.stringify({ shift_id: 'visit-uuid' }),
      }),
    );
    expect(result.data).toEqual(mockResponse);
    expect(result.requestId).toBe('req-123');
  });
});
