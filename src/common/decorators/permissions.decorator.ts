import { SetMetadata } from '@nestjs/common';

export const DECORATOR_PERMISSIONS_KEY = 'rbac_permissions';

export type PermissionAction =
  | 'canView'
  | 'canCreate'
  | 'canEdit'
  | 'canDelete';

export interface RequiredPermission {
  module: string | string[];
  action: PermissionAction | PermissionAction[];
}

export const RequirePermission = (
  module: string | string[],
  action: PermissionAction | PermissionAction[],
) =>
  SetMetadata(DECORATOR_PERMISSIONS_KEY, {
    module,
    action,
  });
