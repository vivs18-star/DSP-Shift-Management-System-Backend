import { stripSensitiveToolFields } from './phi';

describe('stripSensitiveToolFields', () => {
  it('drops address, email, and notes from nested tool payloads', () => {
    const cleaned = stripSensitiveToolFields({
      tool: 'search_clients',
      items: [
        {
          name: 'Jane Doe',
          address: '12 Main St',
          email: 'jane@agency.com',
          notes: 'clinical note',
          status: 'ACTIVE',
        },
      ],
    }) as { items: Array<Record<string, unknown>> };

    expect(cleaned.items[0]).toEqual({ name: 'Jane Doe', status: 'ACTIVE' });
  });
});
