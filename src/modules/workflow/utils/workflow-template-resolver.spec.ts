import { resolveWorkflowTemplate } from './workflow-template-resolver';

describe('resolveWorkflowTemplate', () => {
  it('resolves nested merge tags', () => {
    const resolved = resolveWorkflowTemplate(
      'Hello {{client.firstName}} {{client.lastName}}',
      {
        client: {
          firstName: 'John',
          lastName: 'Smith',
        },
      },
    );

    expect(resolved).toBe('Hello John Smith');
  });

  it('returns empty string for missing variables', () => {
    const resolved = resolveWorkflowTemplate('Status: {{client.status}}', {
      client: {},
    });

    expect(resolved).toBe('Status: ');
  });

  it('keeps string stable when no tags are present', () => {
    const resolved = resolveWorkflowTemplate('No tags here', {});

    expect(resolved).toBe('No tags here');
  });
});
