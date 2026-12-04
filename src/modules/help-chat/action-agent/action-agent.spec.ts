import { Logger } from '@nestjs/common';
import { RbacModule } from '@common/constants';
import {
  ACTION_AGENT_ERROR_ANSWER,
  ACTION_AGENT_FORBIDDEN_ANSWER,
  ActionAgent,
} from './action-agent';
import { ActionTool } from './action-agent.types';

describe('ActionAgent', () => {
  const caller = { orgId: 'org-1', userId: 'user-1', sessionId: 'session-1' };
  let repository: {
    findCallerRole: jest.Mock;
    findViewableModules: jest.Mock;
  };
  let tool: ActionTool & { execute: jest.Mock };
  let registry: { get: jest.Mock };
  let agent: ActionAgent;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    repository = {
      findCallerRole: jest.fn().mockResolvedValue({
        role_id: 'role-admin',
        role_slug: 'ADMIN',
        in_org: true,
      }),
      findViewableModules: jest
        .fn()
        .mockResolvedValue([RbacModule.WORK, RbacModule.CLIENTS]),
    };
    tool = {
      name: 'get_my_shifts',
      phase: 1,
      orgModule: RbacModule.WORK,
      execute: jest.fn().mockResolvedValue({
        answer: 'Client J.D. at 09:00',
        rowCount: 1,
        outcome: 'ok',
      }),
    };
    registry = { get: jest.fn().mockReturnValue(tool) };
    agent = new ActionAgent(repository as never, registry as never);
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    logSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('resolves role permissions and runs the routed tool', async () => {
    const now = new Date('2026-03-04T12:00:00Z');

    const reply = await agent.handle(
      { tool: 'get_my_shifts', args: { range: 'today' } },
      caller,
      now,
    );

    expect(repository.findCallerRole).toHaveBeenCalledWith('user-1', 'org-1');
    expect(repository.findViewableModules).toHaveBeenCalledWith('role-admin');
    expect(tool.execute).toHaveBeenCalledWith(
      {
        caller,
        now,
        access: expect.objectContaining({
          roleId: 'role-admin',
          roleSlug: 'ADMIN',
          isDsp: false,
          isSuperAdmin: false,
        }),
      },
      { range: 'today' },
    );
    const access = tool.execute.mock.calls[0][0].access;
    expect([...access.viewableModules]).toEqual([
      RbacModule.WORK,
      RbacModule.CLIENTS,
    ]);
    expect(reply).toEqual({
      agent: 'action',
      answer: 'Client J.D. at 09:00',
      toolsUsed: ['get_my_shifts'],
      grounded: true,
      fallbackReason: null,
    });
  });

  it('never logs the tool answer', async () => {
    await agent.handle({ tool: 'get_my_shifts', args: {} }, caller);

    const logged = [...logSpy.mock.calls, ...warnSpy.mock.calls]
      .map((call) => String(call[0]))
      .join('\n');
    expect(logged).toContain('get_my_shifts');
    expect(logged).not.toContain('J.D.');
  });

  it('refuses callers who are not members of the org', async () => {
    repository.findCallerRole.mockResolvedValue({
      role_id: 'role-dsp',
      role_slug: 'DSP',
      in_org: false,
    });

    const reply = await agent.handle(
      { tool: 'get_my_shifts', args: {} },
      caller,
    );

    expect(reply.answer).toBe(ACTION_AGENT_FORBIDDEN_ANSWER);
    expect(tool.execute).not.toHaveBeenCalled();
  });

  it('refuses family portal roles', async () => {
    repository.findCallerRole.mockResolvedValue({
      role_id: 'role-family',
      role_slug: 'FAMILY',
      in_org: true,
    });

    const reply = await agent.handle(
      { tool: 'get_my_shifts', args: {} },
      caller,
    );

    expect(reply.fallbackReason).toBe('action_denied');
    expect(tool.execute).not.toHaveBeenCalled();
  });

  it('treats super admins as fully permitted without loading the matrix', async () => {
    repository.findCallerRole.mockResolvedValue({
      role_id: 'role-super',
      role_slug: 'SUPERADMIN',
      in_org: false,
    });

    await agent.handle({ tool: 'get_my_shifts', args: {} }, caller);

    expect(repository.findViewableModules).not.toHaveBeenCalled();
    expect(tool.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        access: expect.objectContaining({ isSuperAdmin: true }),
      }),
      {},
    );
  });

  it('returns a safe fallback and logs only the error name when a tool fails', async () => {
    tool.execute.mockRejectedValue(
      new Error('invalid input syntax near "Jane Doe"'),
    );

    const reply = await agent.handle(
      { tool: 'get_my_shifts', args: {} },
      caller,
    );

    expect(reply).toEqual(
      expect.objectContaining({
        answer: ACTION_AGENT_ERROR_ANSWER,
        grounded: false,
        fallbackReason: 'action_tool_error',
      }),
    );
    const warned = warnSpy.mock.calls.map((call) => String(call[0])).join();
    expect(warned).toContain('Error');
    expect(warned).not.toContain('Jane');
  });

  it('handles unknown tools without touching the database', async () => {
    registry.get.mockReturnValue(undefined);

    const reply = await agent.handle(
      { tool: 'get_my_shifts', args: {} },
      caller,
    );

    expect(reply.fallbackReason).toBe('action_tool_unknown');
    expect(repository.findCallerRole).not.toHaveBeenCalled();
  });
});
