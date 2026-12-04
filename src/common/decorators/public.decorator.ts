import { SetMetadata } from '@nestjs/common';

export const DECORATOR_PUBLIC_KEY = 'isPublic';

/** Marks a route as accessible without @RolesDecorator (still requires JwtAuthGuard when applied). */
export const Public = () => SetMetadata(DECORATOR_PUBLIC_KEY, true);
