import type { NextFunction, Request, Response } from 'express';
import { safeCompareSecret } from '@common/utils/safe-compare.util';
import { isProductionEnv } from './cors.config';

/**
 * MED-SEC-04: Swagger UI and the OpenAPI JSON list every route and the
 * deployed hosts, so they are not public.
 *
 * - Outside production (local development) Swagger is mounted openly.
 * - In production (NODE_ENV=production, which is every AWS stage) it is
 *   mounted only when SWAGGER_USER and SWAGGER_PASSWORD are both set, and
 *   then behind HTTP basic auth. Otherwise it is not mounted at all.
 */
export type SwaggerAccess =
  | { mode: 'open' }
  | { mode: 'basic-auth'; user: string; password: string }
  | { mode: 'disabled' };

export const SWAGGER_PATH = 'api/docs';

export function resolveSwaggerAccess(
  env: NodeJS.ProcessEnv = process.env,
): SwaggerAccess {
  if (!isProductionEnv(env)) return { mode: 'open' };
  const user = env.SWAGGER_USER?.trim();
  const password = env.SWAGGER_PASSWORD?.trim();
  if (user && password) return { mode: 'basic-auth', user, password };
  return { mode: 'disabled' };
}

/** True for the UI, its assets, and the -json / -yaml documents. */
export function isSwaggerRequestPath(path: string): boolean {
  const base = `/${SWAGGER_PATH}`;
  return (
    path === base ||
    path.startsWith(`${base}/`) ||
    path === `${base}-json` ||
    path === `${base}-yaml`
  );
}

/** Express middleware that requires basic auth on the Swagger paths only. */
export function swaggerBasicAuth(user: string, password: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isSwaggerRequestPath(req.path)) {
      next();
      return;
    }
    const header = req.headers.authorization ?? '';
    const [scheme, encoded] = header.split(' ');
    if (scheme?.toLowerCase() === 'basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const separator = decoded.indexOf(':');
      const givenUser = separator >= 0 ? decoded.slice(0, separator) : '';
      const givenPassword = separator >= 0 ? decoded.slice(separator + 1) : '';
      const userOk = safeCompareSecret(givenUser, user);
      const passwordOk = safeCompareSecret(givenPassword, password);
      if (userOk && passwordOk) {
        next();
        return;
      }
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="API docs"');
    res.status(401).send('Authentication required');
  };
}
