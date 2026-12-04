import { AiAnalyticsService } from './ai-analytics.service';

const FORBIDDEN_USER_FACING = [
  'fallback',
  'orchestrator',
  'python',
  'PYTHON_API_URL',
  'localhost',
  'http',
];

function makeService(agentChat: jest.Mock) {
  const agentClient = { chat: agentChat, clearAgentSession: jest.fn() };
  const sessionService = {
    loadChatSession: jest.fn(() => Promise.resolve([])),
    appendChatTurns: jest.fn(() => Promise.resolve(undefined)),
    appendPageMessage: jest.fn(() => Promise.resolve(undefined)),
  };
  const principalService = {
    signAnalyticsPrincipal: jest.fn(() => 'principal-token'),
  };
  const dashboardService = {
    getStats: jest.fn((): Promise<unknown> =>
      Promise.resolve({ data: { activeDSPs: 3, activeClients: 5 } }),
    ),
  };
  const aiAssistService = {
    getStats: jest.fn(() =>
      Promise.resolve({ data: { queueSize: 1, openIncidents: 0 } }),
    ),
  };
  const service = new AiAnalyticsService(
    agentClient as never,
    sessionService as never,
    { listCatalog: jest.fn(() => []), listDomains: jest.fn(() => []) } as never,
    dashboardService as never,
    aiAssistService as never,
    { getPendingHoursReport: jest.fn() } as never,
    {} as never,
    principalService as never,
  );
  return { service, agentClient, principalService, dashboardService };
}

describe('AiAnalyticsService.chat', () => {
  it('mints a principal for the turn and forwards it to the agent', async () => {
    const agentChat = jest.fn(() =>
      Promise.resolve({ headline: 'Ops', summary: 'All good', tools_used: [] }),
    );
    const { service, principalService } = makeService(agentChat);

    await service.chat(
      'org-1',
      'user-1',
      { message: 'how many shifts?' },
      'ADMIN',
    );

    expect(principalService.signAnalyticsPrincipal).toHaveBeenCalledWith({
      userId: 'user-1',
      orgId: 'org-1',
      role: 'ADMIN',
      sessionId: 'default',
    });
    expect(agentChat).toHaveBeenCalledWith(
      expect.objectContaining({ principal_token: 'principal-token' }),
    );
  });

  it('uses sanitized user-facing copy when the agent is unavailable', async () => {
    const agentChat = jest.fn(() =>
      Promise.reject(new Error('connect ECONNREFUSED http://localhost:8000')),
    );
    const { service } = makeService(agentChat);

    const result = (await service.chat(
      'org-1',
      'user-1',
      { message: 'how many shifts?' },
      'ADMIN',
    )) as { data: Record<string, unknown> };

    const data = result.data;
    expect(data.headline).toBe('Quick Summary');
    const userFacing = [
      data.headline,
      data.summary,
      data.answer,
      data.risk_reason,
    ]
      .join(' ')
      .toLowerCase();
    for (const forbidden of FORBIDDEN_USER_FACING) {
      expect(userFacing).not.toContain(forbidden);
    }
    expect(String(data.summary)).toContain('try again in a moment');
    expect(data.is_fallback).toBe(true);
    expect(data.data_available).toBe(false);
    expect(typeof data.correlation_id).toBe('string');
  });

  it('returns generic copy when both the agent and the data fallback fail', async () => {
    const agentChat = jest.fn(() => Promise.reject(new Error('boom')));
    const { service, dashboardService } = makeService(agentChat);
    dashboardService.getStats.mockImplementation(() =>
      Promise.reject(new Error('relation "visits" does not exist')),
    );

    const result = (await service.chat(
      'org-1',
      'user-1',
      { message: 'how many shifts?' },
      'ADMIN',
    )) as { data: Record<string, unknown> };

    const data = result.data;
    expect(String(data.summary)).toBe(
      "We couldn't load this report right now. Please try again.",
    );
    // The key `correlation_id` itself contains "relation"; check the values.
    const { correlation_id: correlationId, ...rest } = data;
    expect(JSON.stringify(rest)).not.toContain('relation');
    expect(data.data_available).toBe(false);
    expect(typeof correlationId).toBe('string');
  });

  it('suppresses risk alerts when the agent reports unavailable data', async () => {
    const agentChat = jest.fn(() =>
      Promise.resolve({
        headline: 'Ops',
        summary: 'No data',
        risk_level: 'High',
        risk_reason: '0 shifts completed',
        risks: [{ title: 'Nothing completed' }],
        data_status: 'unavailable',
      }),
    );
    const { service } = makeService(agentChat);

    const result = (await service.chat(
      'org-1',
      'user-1',
      { message: 'how many shifts?' },
      'ADMIN',
    )) as { data: Record<string, unknown> };

    expect(result.data.risk_level).toBe('Low');
    expect(result.data.risk_reason).toBe('');
    expect(result.data.risks).toEqual([]);
    expect(result.data.data_available).toBe(false);
  });

  it('keeps risk alerts on complete data', async () => {
    const agentChat = jest.fn(() =>
      Promise.resolve({
        headline: 'Ops',
        summary: 'Backlog',
        risk_level: 'Medium',
        risk_reason: '186 open Action Center items',
      }),
    );
    const { service } = makeService(agentChat);

    const result = (await service.chat(
      'org-1',
      'user-1',
      { message: 'how many shifts?' },
      'ADMIN',
    )) as { data: Record<string, unknown> };

    expect(result.data.risk_level).toBe('Medium');
    expect(result.data.data_available).toBe(true);
    expect(result.data.is_fallback).toBe(false);
  });
});
