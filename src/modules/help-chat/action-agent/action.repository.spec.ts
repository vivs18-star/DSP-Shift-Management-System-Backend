import { ActionRepository } from './action.repository';

describe('ActionRepository', () => {
  let query: jest.Mock;
  let repository: ActionRepository;

  const lastCall = (): [string, unknown[]] =>
    query.mock.calls[query.mock.calls.length - 1] as [string, unknown[]];

  const expectReadOnly = (sql: string) => {
    expect(sql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i);
  };

  beforeEach(() => {
    query = jest.fn().mockResolvedValue([]);
    repository = new ActionRepository({ query } as never);
  });

  it('scopes DSP shift queries by org and caregiver with positional params', async () => {
    const from = new Date('2026-03-04T00:00:00Z');
    const to = new Date('2026-03-05T00:00:00Z');

    await repository.findShifts({
      orgId: 'org-1',
      dspId: 'dsp-1',
      from,
      to,
      order: 'ASC',
    });

    const [sql, params] = lastCall();
    expectReadOnly(sql);
    expect(sql).toContain('v.org_id = $1');
    expect(sql).toContain('v.caregiver_id = $2');
    expect(sql).toContain('v.deleted_at IS NULL');
    expect(sql).toContain('LIMIT $5');
    expect(sql).not.toMatch(/v\.notes/);
    expect(params).toEqual(['org-1', 'dsp-1', from, to, 10]);
  });

  it('omits the caregiver filter for org-wide shift queries', async () => {
    await repository.findShifts({
      orgId: 'org-1',
      dspId: null,
      from: null,
      to: null,
      order: 'DESC',
      limit: 500,
    });

    const [sql, params] = lastCall();
    expect(sql).not.toContain('caregiver_id = $');
    expect(sql).toContain('DESC');
    expect(params).toEqual(['org-1', 50]);
  });

  it('fetchShiftById is org-scoped and never selects notes', async () => {
    query.mockResolvedValue([{ id: 'shift-1' }]);

    const row = await repository.fetchShiftById('org-1', 'shift-1');

    const [sql, params] = lastCall();
    expectReadOnly(sql);
    expect(sql).toContain('v.org_id = $1');
    expect(sql).toContain('v.id = $2');
    expect(sql).not.toMatch(/\bnotes\b/);
    expect(params).toEqual(['org-1', 'shift-1']);
    expect(row).toEqual({ id: 'shift-1' });
  });

  it('returns null when a shift is missing', async () => {
    await expect(
      repository.fetchShiftById('org-1', 'missing'),
    ).resolves.toBeNull();
  });

  it('limits DSP clients to active caregiver assignments', async () => {
    await repository.findClients({ orgId: 'org-1', dspId: 'dsp-1' });

    const [sql, params] = lastCall();
    expectReadOnly(sql);
    expect(sql).toContain('JOIN caregiver_patient cp');
    expect(sql).toContain('cp.deleted_at IS NULL');
    expect(sql).toContain('cp.user_id = $2');
    expect(sql).toContain('p.org_id = $1');
    expect(sql).not.toMatch(/\b(address|phone|notes)\b/);
    expect(params).toEqual(['org-1', 'dsp-1', 10]);
  });

  it('scopes support tickets to the requester', async () => {
    await repository.findSupportTickets({
      orgId: 'org-1',
      userId: 'user-1',
      openOnly: true,
    });

    const [sql, params] = lastCall();
    expectReadOnly(sql);
    expect(sql).toContain('t.requester_user_id = $2');
    expect(sql).toContain("t.status NOT IN ('RESOLVED', 'CLOSED')");
    expect(sql).not.toMatch(/\bdescription\b/);
    expect(params).toEqual(['org-1', 'user-1', 10]);
  });

  it('scopes pending forms to the caller role and user', async () => {
    await repository.findPendingForms({
      orgId: 'org-1',
      userId: 'user-1',
      roleId: 'role-1',
    });

    const [sql, params] = lastCall();
    expectReadOnly(sql);
    expect(sql).toContain('$3 = ANY(t.user_roles)');
    expect(sql).toContain("t.status = 'PUBLISHED'");
    expect(params).toEqual(['org-1', 'user-1', 'role-1', 10]);
  });

  it('scopes self alerts to the DSP or assignee', async () => {
    await repository.findActiveAlerts({ orgId: 'org-1', userId: 'user-1' });

    const [sql, params] = lastCall();
    expectReadOnly(sql);
    expect(sql).toContain('(a.dsp_id = $3 OR a.assigned_to_id = $3)');
    expect(sql).not.toMatch(/\bdetails\b/);
    expect(params).toEqual([
      'org-1',
      ['PENDING', 'OPEN', 'IN_PROGRESS', 'REOPENED'],
      'user-1',
      10,
    ]);
  });

  it('lists only DSP-role members of the org', async () => {
    await repository.findDsps('org-1');

    const [sql, params] = lastCall();
    expectReadOnly(sql);
    expect(sql).toContain('ou.org_id = $1');
    expect(sql).toContain("r.slug = 'DSP'");
    expect(sql).not.toMatch(/\b(email|phone|address)\b/);
    expect(params).toEqual(['org-1', 10]);
  });

  it('checks caller org membership when resolving the role', async () => {
    query.mockResolvedValue([
      { role_id: 'role-1', role_slug: 'DSP', in_org: true },
    ]);

    const role = await repository.findCallerRole('user-1', 'org-1');

    const [sql, params] = lastCall();
    expect(sql).toContain('ou.org_id = $2');
    expect(params).toEqual(['user-1', 'org-1']);
    expect(role).toEqual({ role_id: 'role-1', role_slug: 'DSP', in_org: true });
  });

  it('reads only can_view permissions for a role', async () => {
    query.mockResolvedValue([{ module: 'WORK' }, { module: 'CLIENTS' }]);

    await expect(repository.findViewableModules('role-1')).resolves.toEqual([
      'WORK',
      'CLIENTS',
    ]);
    const [sql] = lastCall();
    expect(sql).toContain('rp.can_view = true');
  });
});
