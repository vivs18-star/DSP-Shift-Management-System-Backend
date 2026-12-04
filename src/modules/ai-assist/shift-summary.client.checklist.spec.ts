import { BadGatewayException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ShiftSummaryClient } from './shift-summary.client';

describe('ShiftSummaryClient generateClientChecklistFromDocuments', () => {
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

  it('POSTs the snake-case document contract to generate-from-documents', async () => {
    const mockResponse = {
      suggestions: [
        {
          label: 'Review medication',
          category: 'CHECKLIST',
          actionable: true,
          frequency_kind: 'DAILY',
          interval_hours: null,
          times_per_day: null,
          comment_required: false,
          time_required: false,
          confidence: 0.91,
          source_file_id: '22222222-2222-2222-2222-222222222222',
          source_filename: 'isp.pdf',
          source_category: 'ISP',
          evidence_excerpt: 'Take medication daily.',
          rationale: 'ISP lists a daily medication task.',
        },
      ],
      usage: { total_tokens: 12 },
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name === 'X-Request-ID' ? 'req-cl' : null),
      },
      json: () => mockResponse,
    });

    const body = {
      client_id: '11111111-1111-1111-1111-111111111111',
      client_name: 'Ada Client',
      documents: [
        {
          file_id: '22222222-2222-2222-2222-222222222222',
          category: 'ISP',
          filename: 'isp.pdf',
          text: 'Take medication daily.',
        },
      ],
      existing_items: [{ label: 'Existing goal', category: 'GOALS' }],
    };

    const result = await client.generateClientChecklistFromDocuments(body, {
      orgId: 'org-1',
      userId: 'user-1',
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/client-checklist/generate-from-documents',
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
    expect(result.data).toEqual(mockResponse);
    expect(result.requestId).toBe('req-cl');
  });

  it('surfaces FastAPI parse errors instead of a generic 502', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 502,
      headers: { get: () => null },
      text: () =>
        Promise.resolve(
          JSON.stringify({
            detail: 'LLM returned an invalid response. Please try again.',
          }),
        ),
    });

    const payload = {
      client_id: '11111111-1111-1111-1111-111111111111',
      documents: [
        {
          file_id: '22222222-2222-2222-2222-222222222222',
          category: 'ISP',
          filename: 'isp.pdf',
          text: 'Take medication daily.',
        },
      ],
      existing_items: [],
    };

    await expect(
      client.generateClientChecklistFromDocuments(payload, {
        orgId: 'org-1',
        userId: 'user-1',
      }),
    ).rejects.toEqual(
      expect.objectContaining({
        message: 'LLM returned an invalid response. Please try again.',
      }),
    );
    await expect(
      client.generateClientChecklistFromDocuments(payload, {
        orgId: 'org-1',
        userId: 'user-1',
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });
});
