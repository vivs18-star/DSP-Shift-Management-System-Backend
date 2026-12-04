import { Roles } from '@common/constants';
import { SavedReportShareTargetType } from './entities/saved-report-share.entity';

export function isShareAdmin(role?: string | null): boolean {
  const slug = (role ?? '').toUpperCase();
  return (
    slug === (Roles.ADMIN as string) || slug === (Roles.SUPERADMIN as string)
  );
}

export function isSuperAdmin(role?: string | null): boolean {
  return (role ?? '').toUpperCase() === (Roles.SUPERADMIN as string);
}

export function canSeeSavedReport(args: {
  role?: string | null;
  userId?: string | null;
  roleId?: string | null;
  createdBy?: string | null;
  shares?: Array<{
    targetType: SavedReportShareTargetType;
    targetId: string;
  }>;
}): boolean {
  if (isShareAdmin(args.role)) return true;
  if (args.createdBy && args.userId && args.createdBy === args.userId) {
    return true;
  }
  return (args.shares ?? []).some((share) => {
    if (
      share.targetType === SavedReportShareTargetType.USER &&
      args.userId &&
      share.targetId === args.userId
    ) {
      return true;
    }
    return (
      share.targetType === SavedReportShareTargetType.ROLE &&
      args.roleId &&
      share.targetId === args.roleId
    );
  });
}
