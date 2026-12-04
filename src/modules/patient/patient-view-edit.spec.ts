import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { DECORATOR_ROLES_KEY, RbacModule, Roles } from '@common/constants';
import { DECORATOR_PERMISSIONS_KEY } from '@common/decorators/permissions.decorator';
import { PatientController } from './patient.controller';
import { PatientService } from './patient.service';

/**
 * Issue #1146 — View Client "Edit" button.
 * The view (GET /patient/:id) exposes `canEdit`, and the edit flow reuses
 * PUT /patient/:id, which is RBAC-guarded and scoped to the caller's org.
 */
describe('View Client edit support', () => {
  function buildService(opts: {
    roleSlug?: string | null;
    roleId?: string;
    canEdit?: boolean | null;
  }) {
    const userRepository = {
      findOne: jest.fn().mockResolvedValue(
        opts.roleSlug === null
          ? { id: 'user-1', role: null }
          : {
              id: 'user-1',
              role: { id: opts.roleId ?? 'role-1', slug: opts.roleSlug },
            },
      ),
    };
    const permissionRepository = {
      findOne: jest
        .fn()
        .mockResolvedValue(
          opts.canEdit === null || opts.canEdit === undefined
            ? null
            : { canEdit: opts.canEdit },
        ),
    };
    const dataSource = {
      getRepository: jest.fn().mockReturnValue(permissionRepository),
    };
    const service = Object.create(PatientService.prototype) as any;
    service.userRepository = userRepository;
    service.dataSource = dataSource;
    return { service, userRepository, permissionRepository };
  }

  describe('resolveCanEditClient', () => {
    it('allows SuperAdmin without consulting the permission matrix', async () => {
      const { service, permissionRepository } = buildService({
        roleSlug: Roles.SUPERADMIN,
      });
      await expect(
        service.resolveCanEditClient({ id: 'user-1', role: Roles.SUPERADMIN }),
      ).resolves.toBe(true);
      expect(permissionRepository.findOne).not.toHaveBeenCalled();
    });

    it('allows an admin whose role has CLIENTS.canEdit', async () => {
      const { service, permissionRepository } = buildService({
        roleSlug: Roles.ADMIN,
        roleId: 'admin-role',
        canEdit: true,
      });
      await expect(
        service.resolveCanEditClient({ id: 'user-1', role: Roles.ADMIN }),
      ).resolves.toBe(true);
      expect(permissionRepository.findOne).toHaveBeenCalledWith({
        where: { roleId: 'admin-role', module: RbacModule.CLIENTS },
      });
    });

    it('denies a role without CLIENTS.canEdit', async () => {
      const { service } = buildService({
        roleSlug: 'VIEWER',
        canEdit: false,
      });
      await expect(
        service.resolveCanEditClient({ id: 'user-1', role: 'VIEWER' }),
      ).resolves.toBe(false);
    });

    it('denies when no CLIENTS permission row exists', async () => {
      const { service } = buildService({ roleSlug: 'VIEWER', canEdit: null });
      await expect(
        service.resolveCanEditClient({ id: 'user-1', role: 'VIEWER' }),
      ).resolves.toBe(false);
    });

    it('denies DSP and Care Coordinator (not on the update role surface)', async () => {
      for (const slug of [Roles.DSP, Roles.CARE_COORDINATOR]) {
        const { service, permissionRepository } = buildService({
          roleSlug: slug,
          canEdit: true,
        });
        await expect(
          service.resolveCanEditClient({ id: 'user-1', role: slug }),
        ).resolves.toBe(false);
        expect(permissionRepository.findOne).not.toHaveBeenCalled();
      }
    });

    it('denies when the user or role cannot be resolved', async () => {
      const { service } = buildService({ roleSlug: null });
      await expect(service.resolveCanEditClient({ id: 'user-1' })).resolves.toBe(
        false,
      );
      await expect(service.resolveCanEditClient({})).resolves.toBe(false);
    });
  });

  describe('update', () => {
    it('scopes the client lookup to the caller organization', async () => {
      const patientRepository = {
        findOne: jest.fn().mockResolvedValue(null),
      };
      const service = Object.create(PatientService.prototype) as any;
      service.patientRepository = patientRepository;

      const clientId = '33333333-3333-4333-8333-333333333333';
      await expect(
        service.update(clientId, { firstName: 'X' }, 'actor-1', 'org-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(patientRepository.findOne).toHaveBeenCalledWith({
        where: { id: clientId, orgId: 'org-1' },
      });
    });
  });

  describe('PatientController guards', () => {
    const proto = PatientController.prototype;

    it('guards PUT /patient/:id with CLIENTS.canEdit for Admin/SuperAdmin', () => {
      expect(
        Reflect.getMetadata(DECORATOR_PERMISSIONS_KEY, proto.update),
      ).toEqual({ module: RbacModule.CLIENTS, action: 'canEdit' });
      expect(Reflect.getMetadata(DECORATOR_ROLES_KEY, proto.update)).toEqual([
        Roles.ADMIN,
        Roles.SUPERADMIN,
      ]);
    });

    it('guards GET /patient/:id with CLIENTS.canView', () => {
      expect(
        Reflect.getMetadata(DECORATOR_PERMISSIONS_KEY, proto.findOne),
      ).toEqual({ module: RbacModule.CLIENTS, action: 'canView' });
    });

    it('passes the caller org to the update service', async () => {
      const patientService = { update: jest.fn().mockResolvedValue('ok') };
      const controller = Object.create(proto) as any;
      controller.patientService = patientService;

      await expect(
        controller.update(
          'patient-1',
          { firstName: 'X' },
          { id: 'actor-1', org_id: 'org-1' },
        ),
      ).resolves.toBe('ok');
      expect(patientService.update).toHaveBeenCalledWith(
        'patient-1',
        { firstName: 'X' },
        'actor-1',
        'org-1',
      );
    });

    it('rejects an update without an organization', () => {
      const controller = Object.create(proto) as any;
      controller.patientService = { update: jest.fn() };
      expect(() => controller.update('patient-1', {}, { id: 'actor-1' })).toThrow(
        BadRequestException,
      );
    });
  });
});
