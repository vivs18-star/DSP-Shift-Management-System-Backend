import { withBlackoutExceptionDeepLink } from './blackout-exception-notification-deep-link.util';

describe('blackout exception notification deep links', () => {
  const exceptionId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

  it('appends a translation-safe exception marker', () => {
    expect(
      withBlackoutExceptionDeepLink('Exception requested.', exceptionId),
    ).toBe(`Exception requested. <!--rg-blackout-exception:${exceptionId}-->`);
  });

  it('does not duplicate an existing marker', () => {
    const linked = withBlackoutExceptionDeepLink(
      'Exception requested.',
      exceptionId,
    );
    expect(withBlackoutExceptionDeepLink(linked, exceptionId)).toBe(linked);
  });
});
