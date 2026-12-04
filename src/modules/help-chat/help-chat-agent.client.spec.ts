import { HelpChatAgentClient } from './help-chat-agent.client';
import { HELP_CHAT_FALLBACK_ANSWER } from './constants/help-chat.constants';

describe('HelpChatAgentClient', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.HELP_CHAT_AGENT_URL;
    delete process.env.SHIFT_SUMMARY_URL;
    delete process.env.HELP_CHAT_API_KEY;
    delete process.env.SHIFT_SUMMARY_API_KEY;
  });

  it('maps answer field to assistant reply content', async () => {
    process.env.HELP_CHAT_AGENT_URL = 'http://localhost:8000/api/v1/agent/chat';
    process.env.HELP_CHAT_API_KEY = 'test-api-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => ({
        agent: 'help-agent',
        answer: 'You can clock in offline from the shift screen.',
        requires_confirmation: false,
        session_id: 'session-1',
        tools_used: ['knowledge', 'llm'],
        escalated: true,
        support_ticket: {
          local_id: 'ticket-1',
          ticket_number: 'RG-1',
          reference_id: 'RG-1',
          status: 'OPEN',
          routed_team: 'SUPPORT',
          issue_category: 'GENERAL_SUPPORT',
        },
      }),
    });

    const client = new HelpChatAgentClient();
    const result = await client.ask({
      message: 'How do I clock in offline?',
      sessionId: 'session-1',
      userRole: 'dsp',
      orgId: 'org-1',
      userId: 'user-1',
    });

    expect(result.answer).toBe(
      'You can clock in offline from the shift screen.',
    );
    expect(result.agent).toBe('help-agent');
    expect(result.toolsUsed).toEqual(['knowledge', 'llm']);
    expect(result.escalated).toBe(true);
    expect(result.supportTicket).toEqual({
      localId: 'ticket-1',
      ticketNumber: 'RG-1',
      referenceId: 'RG-1',
      status: 'OPEN',
      routedTeam: 'SUPPORT',
      issueCategory: 'GENERAL_SUPPORT',
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/agent/chat',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-API-Key': 'test-api-key',
          'X-Org-Id': 'org-1',
          'X-Caller-User-Id': 'user-1',
        }),
        body: JSON.stringify({
          message: 'How do I clock in offline?',
          session_id: 'session-1',
          user_role: 'dsp',
          confirm: false,
          escalate: false,
          message_history: [],
        }),
      }),
    );
  });

  it('sends message_history in the agent payload', async () => {
    process.env.HELP_CHAT_AGENT_URL = 'http://localhost:8000/api/v1/agent/chat';
    process.env.HELP_CHAT_API_KEY = 'test-api-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => ({
        answer: 'Follow-up answer.',
        session_id: 'session-1',
      }),
    });

    const client = new HelpChatAgentClient();
    await client.ask({
      message: 'Can you clarify that?',
      sessionId: 'session-1',
      userRole: 'dsp',
      orgId: 'org-1',
      userId: 'user-1',
      messageHistory: [
        { role: 'user', content: 'Where are my shifts?' },
        { role: 'assistant', content: 'They are on the dashboard.' },
      ],
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/agent/chat',
      expect.objectContaining({
        body: JSON.stringify({
          message: 'Can you clarify that?',
          session_id: 'session-1',
          user_role: 'dsp',
          confirm: false,
          escalate: false,
          message_history: [
            { role: 'user', content: 'Where are my shifts?' },
            { role: 'assistant', content: 'They are on the dashboard.' },
          ],
        }),
      }),
    );
  });

  it('sends escalate flag in the agent payload', async () => {
    process.env.HELP_CHAT_AGENT_URL = 'http://localhost:8000/api/v1/agent/chat';
    process.env.HELP_CHAT_API_KEY = 'test-api-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => ({
        answer: 'Ticket created.',
        escalated: true,
        session_id: 'session-1',
      }),
    });

    const client = new HelpChatAgentClient();
    await client.ask({
      message: 'I need live support',
      sessionId: 'session-1',
      userRole: 'dsp',
      orgId: 'org-1',
      userId: 'user-1',
      escalate: true,
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/agent/chat',
      expect.objectContaining({
        body: JSON.stringify({
          message: 'I need live support',
          session_id: 'session-1',
          user_role: 'dsp',
          confirm: false,
          escalate: true,
          message_history: [],
        }),
      }),
    );
  });

  it('returns fallback when answer is empty', async () => {
    process.env.HELP_CHAT_AGENT_URL = 'http://localhost:8000/api/v1/agent/chat';
    process.env.SHIFT_SUMMARY_API_KEY = 'shared-api-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => ({ answer: '' }),
    });

    const client = new HelpChatAgentClient();
    const result = await client.ask({
      message: 'test',
      sessionId: 'session-1',
      userRole: 'dsp',
      orgId: 'org-1',
      userId: 'user-1',
    });

    expect(result.answer).toBe(HELP_CHAT_FALLBACK_ANSWER);
    expect(result.grounded).toBe(false);
  });

  it('returns fallback when API key is missing', async () => {
    process.env.HELP_CHAT_AGENT_URL = 'http://localhost:8000/api/v1/agent/chat';
    global.fetch = jest.fn();

    const client = new HelpChatAgentClient();
    const result = await client.ask({
      message: 'test',
      sessionId: 'session-1',
      userRole: 'dsp',
      orgId: 'org-1',
      userId: 'user-1',
    });

    expect(result.fallbackReason).toBe('agent_auth_missing');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('uses SHIFT_SUMMARY_API_KEY when help chat keys are not set', async () => {
    process.env.HELP_CHAT_AGENT_URL = 'http://localhost:8000/api/v1/agent/chat';
    process.env.SHIFT_SUMMARY_API_KEY = 'shift-summary-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => ({
        agent: 'help-agent',
        answer: 'Your shifts are on the dashboard.',
        session_id: 'session-1',
      }),
    });

    const client = new HelpChatAgentClient();
    const result = await client.ask({
      message: 'Where can I find my assigned shifts?',
      sessionId: 'session-1',
      userRole: 'dsp',
      orgId: 'org-1',
      userId: 'user-1',
    });

    expect(result.answer).toBe('Your shifts are on the dashboard.');
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/v1/agent/chat',
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-API-Key': 'shift-summary-key',
        }),
      }),
    );
  });
});
