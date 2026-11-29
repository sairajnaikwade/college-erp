import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { env } from '../config/environment';
import { ApiError } from '../utils';

/**
 * Timing-safe string comparison to protect against timing side-channel attacks.
 */
function safeTimingCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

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

  // Preflight CORS requests should not be blocked by the staging guard
  if (req.method === 'OPTIONS') {
    return next();
  }

  // Health check and SOC server-to-server endpoints remain open
  // (SOC endpoints are strictly protected by their own HMAC signature verification)
  const path = (req.path || '').toLowerCase();
  const orig = (req.originalUrl || '').split('?')[0].toLowerCase();
  if (
    path === '/health' ||
    path === '/api/health' ||
    path === '/healthz' ||
    orig === '/health' ||
    orig === '/api/health' ||
    orig === '/healthz' ||
    path.startsWith('/soc/') ||
    orig.startsWith('/api/soc/')
  ) {
    return next();
  }

  // Extract authentication signals
  const cfUserEmail = req.headers['cf-access-authenticated-user-email'];
  const cfJwtAssertion = req.headers['cf-access-jwt-assertion'];
  const hasCfAuth = Boolean(cfUserEmail || cfJwtAssertion);

  // Check 1: Cloudflare Access Gateway Assertion
  if (hasCfAuth) {
    console.info(`[STAGING GUARD] Access granted for ${req.method} ${req.originalUrl || req.path} via Cloudflare Access`);
    return next();
  }

  // Check 2: Staging Access Secret Header or Query
  const expectedSecret = env.stagingAccessSecret;
  const isSecretConfigured = Boolean(expectedSecret && expectedSecret.length > 0);

  const rawKey =
    req.headers['x-staging-access-key'] ||
    req.headers['x-staging-secret'] ||
    req.query.staging_key;

  let providedKey = '';
  if (Array.isArray(rawKey)) {
    providedKey = typeof rawKey[0] === 'string' ? rawKey[0] : '';
  } else if (typeof rawKey === 'string') {
    providedKey = rawKey;
  }
  providedKey = providedKey.trim().replace(/^["']|["']$/g, '');

  if (isSecretConfigured && providedKey && safeTimingCompare(providedKey, expectedSecret)) {
    console.info(`[STAGING GUARD] Access granted for ${req.method} ${req.originalUrl || req.path} via Staging Access Key`);
    return next();
  }

  // Check 3: Staging Basic Auth
  const expectedBasic = env.stagingBasicAuth;
  const isBasicConfigured = Boolean(expectedBasic && expectedBasic.length > 0);
  const authHeader = req.headers.authorization;
  const hasBasicHeader = Boolean(authHeader && authHeader.startsWith('Basic '));

  if (isBasicConfigured && hasBasicHeader && authHeader) {
    const credentials = Buffer.from(authHeader.split(' ')[1] || '', 'base64').toString('ascii').trim();
    if (safeTimingCompare(credentials, expectedBasic)) {
      console.info(`[STAGING GUARD] Access granted for ${req.method} ${req.originalUrl || req.path} via Basic Auth`);
      return next();
    }
  }

  // Safe diagnostic log — NEVER logs actual secret or key values
  const hasAccessKeyHeader = Boolean(req.headers['x-staging-access-key']);
  const hasSecretHeader = Boolean(req.headers['x-staging-secret']);
  const hasQueryKey = Boolean(req.query.staging_key);

  console.warn(
    `[STAGING GUARD] Access denied (403) for ${req.method} ${req.originalUrl || req.path} — ` +
    `Headers: [x-staging-access-key: ${hasAccessKeyHeader}, x-staging-secret: ${hasSecretHeader}, cf-access: ${hasCfAuth}, basic-auth: ${hasBasicHeader}] | ` +
    `Query: [staging_key: ${hasQueryKey}] | ` +
    `Server Secret Configured: ${isSecretConfigured}`
  );

  // Fails closed if staging access protection is violated
  return next(
    ApiError.forbidden(
      'Staging Access Restricted: Valid staging gateway credentials (Cloudflare Access or X-Staging-Access-Key) required.'
    )
  );
}
