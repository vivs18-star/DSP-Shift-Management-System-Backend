import { DECORATOR_ROLES_KEY, Roles } from '@common/constants';
import { UserController } from './user.controller';

/* The package ships ESM that Jest cannot require; these tests only read metadata. */
jest.mock('@nestjs/mapped-types', () => ({
  PartialType: (base: unknown) => base,
}));

describe('UserController', () => {
  describe('role metadata', () => {
    /* Reflect.getMetadata reads Nest SetMetadata on the handler function. */
    /* eslint-disable @typescript-eslint/unbound-method */
    it('getDSPClients is restricted to the admin portal roles', () => {
      expect(
        Reflect.getMetadata(
          DECORATOR_ROLES_KEY,
          UserController.prototype.getDSPClients,
        ),
      ).toEqual([Roles.ADMIN, Roles.SUPERADMIN]);
    });
    /* eslint-enable @typescript-eslint/unbound-method */
  });
});
