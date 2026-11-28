import { Request, Response, NextFunction } from 'express';
import { env } from '../config/environment';
import { ApiError } from '../utils';

/**
 * Staging Access Guard Middleware.
 * Strictly enforces gateway access controls on the staging deployment.
 * Protects vulnerable demo capabilities from public exposure.
 *
 * Supported Access Layers:
 * 1. Cloudflare Access (Cf-Access-Authenticated-User-Email / Cf-Access-Jwt-Assertion headers)
 * 2. Staging Gateway Key (X-Staging-Access-Key / X-Staging-Secret / query param staging_key)
 * 3. Staging Basic Auth (Authorization: Basic ...)
 *
 * In production or local development, this middleware is a no-op.
 * In staging, requests failing all checks are rejected with 403 Forbidden.
 */
export function stagingAccessGuard(req: Request, _res: Response, next: NextFunction): void {
  // Only applies to staging environment
  if (!env.isStaging) {
    return next();
  }

  // Health check endpoint remains open for Render health monitoring
  const path = req.path.toLowerCase();
  if (path === '/health' || path === '/api/health' || path === '/healthz') {
    return next();
  }

  // Check 1: Cloudflare Access Gateway Assertion
  const cfUserEmail = req.headers['cf-access-authenticated-user-email'];
  const cfJwtAssertion = req.headers['cf-access-jwt-assertion'];
  if (cfUserEmail || cfJwtAssertion) {
    return next();
  }

  // Check 2: Staging Access Secret Header or Query
  const expectedSecret = env.stagingAccessSecret;
  if (expectedSecret) {
    const providedKey =
      req.headers['x-staging-access-key'] ||
      req.headers['x-staging-secret'] ||
      req.query.staging_key;

    if (providedKey && providedKey === expectedSecret) {
      return next();
    }
  }

  // Check 3: Staging Basic Auth
  const expectedBasic = env.stagingBasicAuth;
  if (expectedBasic) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Basic ')) {
      const credentials = Buffer.from(authHeader.split(' ')[1], 'base64').toString('ascii');
      if (credentials === expectedBasic) {
        return next();
      }
    }
  }

  // Fails closed if staging access protection is violated
  return next(
    ApiError.forbidden(
      'Staging Access Restricted: Valid staging gateway credentials (Cloudflare Access or X-Staging-Access-Key) required.'
    )
  );
}
