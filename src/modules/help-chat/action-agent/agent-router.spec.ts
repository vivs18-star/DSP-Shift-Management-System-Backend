import { AgentRoute, AgentRouter } from './agent-router';

describe('AgentRouter', () => {
  const router = new AgentRouter();
  const shiftId = '3f2b8c1e-9a4d-4e2b-8f61-0c5d7a9b1e23';

  const toolFor = (message: string) => {
    const decision = router.route(message);
    return decision.route === AgentRoute.ACTION
      ? decision.invocation.tool
      : decision.route;
  };

  it.each([
    ['What are my shifts today?', 'get_my_shifts'],
    ['Show my upcoming shifts', 'get_my_shifts'],
    ['Am I working tomorrow?', 'get_my_shifts'],
    ['Who are my clients?', 'get_my_clients'],
    ['List my assigned clients', 'get_my_clients'],
    [`Show details for shift ${shiftId}`, 'get_shift_details'],
    [shiftId, 'get_shift_details'],
    ['What is the care plan status for my shift?', 'get_shift_care_plan_status'],
    ['Do I have any incomplete shifts?', 'get_incomplete_shifts'],
    ['What is the status of my support tickets?', 'get_my_support_tickets'],
    ['Do I have pending forms?', 'get_pending_forms'],
    ['Show active alerts', 'get_active_alerts'],
    ['List all DSPs', 'get_dsp_list'],
    ['Give me a weekly shift summary', 'get_report_summary'],
    ['Client summary please', 'get_client_summary'],
  ])('routes "%s" to the Action Agent tool %s', (message, tool) => {
    expect(toolFor(message)).toBe(tool);
  });

  it.each([
    'How do I clock in offline?',
    'How do I complete shift documentation?',
    'Where can I find my assigned shifts?',
    'What should I do if GPS is unavailable?',
    'Show me the interactive DSP training',
    'Where can I review system-wide reports?',
    'Where do I view assigned clients?',
    'How do I review incomplete shift documentation?',
    'Hello',
  ])('keeps knowledge question "%s" on the KnowledgeAgent', (message) => {
    expect(router.route(message).route).toBe(AgentRoute.KNOWLEDGE);
  });

  it.each([
    'I need to talk to a human',
    'Please connect me to support.',
    'The app is not working when I clock out',
    'I want to create a support ticket',
  ])('routes support issue "%s" to the SupportAgent first', (message) => {
    expect(router.route(message).route).toBe(AgentRoute.SUPPORT);
  });

  it('routes explicit escalation to support even for data-looking messages', () => {
    expect(router.route('my shifts', { escalate: true }).route).toBe(
      AgentRoute.SUPPORT,
    );
  });

  it('extracts shift IDs, range and scope', () => {
    const decision = router.route(
      `What's left on the care plan for shift ${shiftId.toUpperCase()}?`,
    );
    expect(decision.route).toBe(AgentRoute.ACTION);
    expect(decision.invocation).toEqual({
      tool: 'get_shift_care_plan_status',
      args: { shiftId },
    });

    const orgShifts = router.route('Show all org shifts tomorrow');
    expect(orgShifts.invocation).toEqual({
      tool: 'get_my_shifts',
      args: { range: 'tomorrow', scope: 'org' },
    });
  });

  it('uses a client ID for client summaries', () => {
    const decision = router.route(`Client summary for ${shiftId}`);
    expect(decision.invocation).toEqual({
      tool: 'get_client_summary',
      args: { clientId: shiftId },
    });
  });
});
