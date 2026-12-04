import { DECORATOR_ROLES_KEY, Roles } from '@common/constants';
import { DECORATOR_PUBLIC_KEY } from '@common/decorators/public.decorator';
import { TimeCardAdjustmentController } from './time-card-adjustment.controller';

describe('TimeCardAdjustmentController', () => {
  describe('role metadata', () => {
    const resolvers = [Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR];

    /* Reflect.getMetadata reads Nest SetMetadata on the handler function. */
    /* eslint-disable @typescript-eslint/unbound-method */
    it.each(['getEligibleShifts', 'create'] as const)(
      '%s is restricted to DSP',
      (handler) => {
        expect(
          Reflect.getMetadata(
            DECORATOR_ROLES_KEY,
            TimeCardAdjustmentController.prototype[handler],
          ),
        ).toEqual([Roles.DSP]);
      },
    );

    it('getPendingVisitIds matches the roles the service accepts', () => {
      expect(
        Reflect.getMetadata(
          DECORATOR_ROLES_KEY,
          TimeCardAdjustmentController.prototype.getPendingVisitIds,
        ),
      ).toEqual([Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN]);
    });

    it.each(['getResolveDetails', 'deny', 'implement'] as const)(
      '%s is restricted to resolver roles and is not public',
      (handler) => {
        const route = TimeCardAdjustmentController.prototype[handler];

        expect(Reflect.getMetadata(DECORATOR_ROLES_KEY, route)).toEqual(
          resolvers,
        );
        expect(
          Reflect.getMetadata(DECORATOR_PUBLIC_KEY, route),
        ).toBeUndefined();
      },
    );
    /* eslint-enable @typescript-eslint/unbound-method */
  });
});
