import { GatewayTimeoutException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { AiAnalyticsAgentClient } from './ai-analytics-agent.client';
import { AI_ANALYTICS_TIMEOUT_MS } from './ai-analytics.constants';

function makeClient(): AiAnalyticsAgentClient {
  const config = {
    get: (key: string) =>
      ({
        'shiftSummary.baseUrl': 'http://agent.internal:8000',
        'shiftSummary.apiKey': 'service-key',
      })[key],
  } as unknown as ConfigService;
  return new AiAnalyticsAgentClient(config);
}

describe('AiAnalyticsAgentClient.chat', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('sends the API key and forwards the principal token in the body', async () => {
    const fetchMock = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ headline: 'Ops' }),
      }),
    );
    global.fetch = fetchMock as never;

    const client = makeClient();
    await client.chat({
      question: 'how many shifts?',
      org_id: 'org-1',
      user_id: 'user-1',
      conversation_id: 'conv-1',
      principal_token: 'principal-token',
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(init.headers['X-API-Key']).toBe('service-key');
    expect(JSON.parse(init.body).principal_token).toBe('principal-token');
    expect(init.headers['X-AI-Server-Principal']).toBe('principal-token');
  });

  it('honors the full per-request timeout even after a session cleanup call', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_url: string, init?: { signal?: AbortSignal }) => {
      // Session cleanup carries no abort signal and resolves immediately;
      // the chat call hangs until its own per-request signal aborts.
      if (!init?.signal) return Promise.resolve({ ok: true });
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    }) as never;

    const client = makeClient();
    await client.clearAgentSession('org-1', 'user-1').catch(() => undefined);

    const pending = client.chat({
      question: 'how many shifts?',
      org_id: 'org-1',
      user_id: 'user-1',
    });
    const expectation = expect(pending).rejects.toThrow(
      GatewayTimeoutException,
    );

    // One millisecond before the analytics timeout the request is still live.
    jest.advanceTimersByTime(AI_ANALYTICS_TIMEOUT_MS - 1);
    jest.advanceTimersByTime(1);
    await expectation;
  });
});
