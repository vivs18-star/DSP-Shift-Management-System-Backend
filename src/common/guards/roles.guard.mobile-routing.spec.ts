import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles } from '@common/constants';
import { DashboardController } from '@modules/dashboard/dashboard.controller';
import { FamilyPortalController } from '@modules/family-portal/family-portal.controller';
import { VisitController } from '@modules/visit/visit.controller';
import { RolesGuard } from './roles.guard';

/* The package ships ESM that Jest cannot require; these tests only read metadata. */
jest.mock('@nestjs/mapped-types', () => ({
  PartialType: (base: unknown) => base,
}));

/**
 * RG-MOB-01 (PWA & mobile audit): role-based routing for the workflows the
 * phone app depends on. Uses the real route metadata, so a change to a
 * controller's @RolesDecorator that would lock DSP or Family users out of
 * their mobile screens fails here. See docs/PWA-MOBILE-AUDIT.md.
 */

type Handler = (...args: never[]) => unknown;
type ControllerClass = abstract new (...args: never[]) => unknown;

/* Reflect metadata is read from the handler function by identity. */
/* eslint-disable @typescript-eslint/unbound-method */
const routes = {
  dspActiveVisit: [VisitController, VisitController.prototype.getMyActiveVisit],
  dspVisitList: [VisitController, VisitController.prototype.getAllVisit],
  dspDashboardStats: [
    VisitController,
    VisitController.prototype.dashboardStatistics,
  ],
  clockInOut: [VisitController, VisitController.prototype.createVisit],
  updateShift: [VisitController, VisitController.prototype.update],
  offlineUpload: [VisitController, VisitController.prototype.bulkUpsertVisit],
  offlineDownload: [
    VisitController,
    VisitController.prototype.findUpdatedVisit,
  ],
  geofenceCheck: [
    VisitController,
    VisitController.prototype.checkSafeZoneLocation,
  ],
  adminDashboardStats: [
    DashboardController,
    DashboardController.prototype.getStats,
  ],
  familyContext: [
    FamilyPortalController,
    FamilyPortalController.prototype.getContext,
  ],
  familyCurrentShift: [
    FamilyPortalController,
    FamilyPortalController.prototype.getCurrentShift,
  ],
  familyPreviousShifts: [
    FamilyPortalController,
    FamilyPortalController.prototype.getPreviousShifts,
  ],
  familyReportNote: [
    FamilyPortalController,
    FamilyPortalController.prototype.submitReportNote,
  ],
} as const satisfies Record<string, readonly [ControllerClass, Handler]>;
/* eslint-enable @typescript-eslint/unbound-method */

type RouteName = keyof typeof routes;

describe('RolesGuard — mobile role-based routing (RG-MOB-01)', () => {
  const userRepository = { findOne: jest.fn() };
  const guard = new RolesGuard(new Reflector(), userRepository as never);

  const contextFor = (route: RouteName): ExecutionContext => {
    const [controller, handler] = routes[route];
    return {
      getHandler: () => handler,
      getClass: () => controller,
      switchToHttp: () => ({
        getRequest: () => ({ user: { id: 'user-1' } }),
      }),
    } as unknown as ExecutionContext;
  };

  const asRole = (slug: Roles) => {
    userRepository.findOne.mockResolvedValue({
      id: 'user-1',
      role: { id: `role-${slug}`, slug },
    });
  };

  beforeEach(() => {
    userRepository.findOne.mockReset();
  });

  describe('DSP', () => {
    beforeEach(() => asRole(Roles.DSP));

    it.each<RouteName>([
      'dspActiveVisit',
      'dspVisitList',
      'dspDashboardStats',
      'clockInOut',
      'updateShift',
      'offlineUpload',
      'offlineDownload',
      'geofenceCheck',
    ])('may call %s', async (route) => {
      await expect(guard.canActivate(contextFor(route))).resolves.toBe(true);
    });

    it.each<RouteName>([
      'adminDashboardStats',
      'familyContext',
      'familyCurrentShift',
      'familyReportNote',
    ])('is routed away from %s', async (route) => {
      await expect(guard.canActivate(contextFor(route))).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe.each([Roles.FAMILY, Roles.RESPONSIBLE_PARTY])('%s', (slug) => {
    beforeEach(() => asRole(slug));

    it.each<RouteName>([
      'familyContext',
      'familyCurrentShift',
      'familyPreviousShifts',
      'familyReportNote',
    ])('may call %s', async (route) => {
      await expect(guard.canActivate(contextFor(route))).resolves.toBe(true);
    });

    it('is routed away from the DSP-only geofence check', async () => {
      await expect(
        guard.canActivate(contextFor('geofenceCheck')),
      ).rejects.toThrow(ForbiddenException);
    });

    it.each<RouteName>(['clockInOut', 'adminDashboardStats'])(
      'passes RolesGuard on permission-gated admin route %s (PermissionsGuard decides)',
      async (route) => {
        // Documented in docs/PWA-MOBILE-AUDIT.md (DEF-01): Family-portal
        // roles reach ADMIN routes that declare @RequirePermission, so the
        // RBAC matrix is the only gate for them on those routes.
        await expect(guard.canActivate(contextFor(route))).resolves.toBe(true);
      },
    );
  });

  describe('Admin', () => {
    beforeEach(() => asRole(Roles.ADMIN));

    it('may call the admin dashboard', async () => {
      await expect(
        guard.canActivate(contextFor('adminDashboardStats')),
      ).resolves.toBe(true);
    });

    it('is routed away from the Family portal', async () => {
      await expect(
        guard.canActivate(contextFor('familyContext')),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  it('rejects a request without an authenticated user id', async () => {
    const [controller, handler] = routes.dspActiveVisit;
    const context = {
      getHandler: () => handler,
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => ({ user: undefined }) }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
    expect(userRepository.findOne).not.toHaveBeenCalled();
  });

  it('rejects a user whose account no longer has a role', async () => {
    userRepository.findOne.mockResolvedValue({ id: 'user-1', role: null });

    await expect(
      guard.canActivate(contextFor('dspActiveVisit')),
    ).rejects.toThrow(ForbiddenException);
  });
});
