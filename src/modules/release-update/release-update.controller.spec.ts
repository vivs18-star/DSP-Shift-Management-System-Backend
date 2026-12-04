import { DECORATOR_ROLES_KEY, SYSTEM_ROLE_SLUGS } from '@common/constants';
import { ReleaseUpdateController } from './release-update.controller';

describe('ReleaseUpdateController', () => {
  describe('role metadata', () => {
    /* Reflect.getMetadata reads Nest SetMetadata on the handler function. */
    /* eslint-disable @typescript-eslint/unbound-method */
    it.each([
      'listUnseen',
      'listAll',
      'dismiss',
      'streamVideo',
      'markViewed',
    ] as const)('%s is open to every system role', (handler) => {
      expect(
        Reflect.getMetadata(
          DECORATOR_ROLES_KEY,
          ReleaseUpdateController.prototype[handler],
        ),
      ).toEqual(SYSTEM_ROLE_SLUGS);
    });
    /* eslint-enable @typescript-eslint/unbound-method */
  });
});
