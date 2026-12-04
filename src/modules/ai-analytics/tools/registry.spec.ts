import { NotFoundException } from '@nestjs/common';
import { AiAnalyticsToolRegistry, TOOL_FAILURE_MESSAGE } from './registry';

function makeRegistry(getStats: unknown): AiAnalyticsToolRegistry {
  return new AiAnalyticsToolRegistry(
    { getStats } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

describe('AiAnalyticsToolRegistry.invoke', () => {
  it('scopes the tool to the given org', async () => {
    const getStats = jest.fn(() => Promise.resolve({ data: { activeDSPs: 2 } }));
    const registry = makeRegistry(getStats);

    const result = await registry.invoke('org-1', 'get_dashboard_counts');

    expect(getStats).toHaveBeenCalledWith('org-1');
    expect(result.error).toBeUndefined();
  });

  it('never leaks internal error details from a failing tool', async () => {
    const getStats = jest.fn(() =>
      Promise.reject(
        new Error('connect ECONNREFUSED 10.0.0.5:5432 relation "visits"'),
      ),
    );
    const registry = makeRegistry(getStats);

    const result = await registry.invoke('org-1', 'get_dashboard_counts');

    expect(result.error).toBe(TOOL_FAILURE_MESSAGE);
    // The key `correlation_id` itself contains "relation"; check the values.
    const { correlation_id: correlationId, ...rest } = result;
    expect(JSON.stringify(rest)).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(rest)).not.toContain('relation');
    expect(typeof correlationId).toBe('string');
    expect(result.data_available).toBe(false);
  });

  it('rejects unknown tools', async () => {
    const registry = makeRegistry(jest.fn());
    await expect(registry.invoke('org-1', 'drop_tables')).rejects.toThrow(
      NotFoundException,
    );
  });
});
