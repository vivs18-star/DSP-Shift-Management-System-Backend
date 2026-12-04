import { DECORATOR_ROLES_KEY, RbacModule, Roles } from '@common/constants';
import { DECORATOR_PERMISSIONS_KEY } from '@common/decorators/permissions.decorator';
import { OrganizationController } from './organization.controller';

/* The package ships ESM that Jest cannot require; these tests only read metadata. */
jest.mock('@nestjs/mapped-types', () => ({
  PartialType: (base: unknown) => base,
}));

describe('OrganizationController role metadata', () => {
  /* eslint-disable @typescript-eslint/unbound-method */
  const proto = OrganizationController.prototype;

  it.each([
    ['create', proto.create],
    ['findAll', proto.findAll],
    ['remove', proto.remove],
  ])('%s is restricted to SuperAdmin', (_name, handler) => {
    expect(Reflect.getMetadata(DECORATOR_ROLES_KEY, handler)).toEqual([
      Roles.SUPERADMIN,
    ]);
  });

  it('update requires Admin/SuperAdmin and the Settings edit permission', () => {
    expect(Reflect.getMetadata(DECORATOR_ROLES_KEY, proto.update)).toEqual([
      Roles.ADMIN,
      Roles.SUPERADMIN,
    ]);
    expect(
      Reflect.getMetadata(DECORATOR_PERMISSIONS_KEY, proto.update),
    ).toEqual({ module: RbacModule.SETTINGS, action: 'canEdit' });
  });

  it('update rejects a caller from another organization', () => {
    const controller = new OrganizationController({
      update: jest.fn(),
    } as never);

    expect(() =>
      controller.update(
        { id: 'admin-1', org_id: 'org-a' } as never,
        'org-b',
        {} as never,
      ),
    ).toThrow('You do not have access to this organization');
  });
  /* eslint-enable @typescript-eslint/unbound-method */
});
