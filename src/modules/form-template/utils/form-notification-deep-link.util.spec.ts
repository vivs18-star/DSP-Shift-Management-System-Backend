import {
  buildFormAssignedNotificationMessage,
  formNotificationChannel,
  stripFormTemplateDeepLink,
  withFormDeepLink,
} from './form-notification-deep-link.util';

describe('form notification deep links', () => {
  const templateId = '11111111-2222-3333-4444-555555555555';

  it('encodes the assigned template in both channel and fallback marker', () => {
    expect(formNotificationChannel(templateId)).toBe(`form:${templateId}`);
    expect(withFormDeepLink('New form assigned.', templateId)).toBe(
      `New form assigned. <!--rg-form-template:${templateId}-->`,
    );
  });

  it('does not duplicate an existing marker', () => {
    const linked = withFormDeepLink('New form assigned.', templateId);
    expect(withFormDeepLink(linked, templateId)).toBe(linked);
  });

  it('builds assign messages with form and client names', () => {
    expect(buildFormAssignedNotificationMessage('Intake Form')).toBe(
      '"Intake Form" is available for you to complete.',
    );
    expect(
      buildFormAssignedNotificationMessage('Intake Form', {
        clientName: 'Jane Doe',
      }),
    ).toBe('"Intake Form" is available for you to complete for Jane Doe.');
  });

  it('strips hidden template markers from display text', () => {
    const raw = withFormDeepLink(
      buildFormAssignedNotificationMessage('Intake Form'),
      templateId,
    );
    expect(stripFormTemplateDeepLink(raw)).toBe(
      '"Intake Form" is available for you to complete.',
    );
  });
});
