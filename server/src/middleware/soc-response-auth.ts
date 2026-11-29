import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { env } from '../config/environment';
import { ApiError } from '../utils/api-error';
import { logger } from '../utils/logger';

const MAX_TIMESTAMP_SKEW_MS = 300 * 1000; // 5 minutes validity window

/**
 * Server-to-server authentication middleware for SOC CoPilot incident response actions
 * (BLOCK_USER, UNBLOCK_USER).
 *
 * Verifies:
 * 1. Dedicated response secret configured in environment (SOC_RESPONSE_SECRET).
 * 2. Presence of X-SOC-Timestamp and X-SOC-Signature headers.
 * 3. Timestamp within 5-minute validity window to prevent replay attacks.
 * 4. HMAC-SHA256 signature using exact canonical message: `timestamp + "." + rawBody`.
 * 5. Constant-time signature comparison to eliminate timing side-channels.
 */
export function verifySocResponseSignature(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  try {
    const responseSecret = env.socResponseSecret;

    if (!responseSecret) {
      logger.error('[SOC-RESPONSE] Missing SOC_RESPONSE_SECRET (or SOC_COPILOT_SECRET) in environment.');
      throw ApiError.internal('SOC response authentication secret is not configured on this server.');
    }

    // 1. Extract required headers (case-insensitive in Express)
    const timestamp = (req.headers['x-soc-timestamp'] as string) || '';
    const signature = (req.headers['x-soc-signature'] as string) || '';

    if (!timestamp || !signature) {
      throw ApiError.unauthorized(
        'Missing required SOC authentication headers (X-SOC-Timestamp, X-SOC-Signature).'
      );
    }

    // 2. Timestamp validity / replay protection (5-minute window)
    const reqTime = new Date(timestamp).getTime();
    if (isNaN(reqTime)) {
      throw ApiError.badRequest('Invalid X-SOC-Timestamp header. Expected valid ISO 8601 string.');
    }

    const now = Date.now();
    if (Math.abs(now - reqTime) > MAX_TIMESTAMP_SKEW_MS) {
      logger.warn(
        `[SOC-RESPONSE] Timestamp expired or outside 5-minute validity window. Request time: ${new Date(
          reqTime
        ).toISOString()}, Server time: ${new Date(now).toISOString()}`
      );
      throw ApiError.unauthorized(
        'Request timestamp expired or skewed beyond permitted 5-minute window (replay prevention).'
      );
    }

    // 3. Read exact raw request body bytes (do NOT re-serialize JSON)
    const rawBodyBuffer: Buffer | undefined = (req as any).rawBody;
    const rawBodyString: string = rawBodyBuffer
      ? rawBodyBuffer.toString('utf8')
      : JSON.stringify(req.body || {});

    // 4. Construct canonical message: timestamp + "." + exact_raw_request_body
    const canonicalMessage = `${timestamp}.${rawBodyString}`;

    // 5. Compute expected HMAC-SHA256 signature using response_secret
    const expectedSignature = crypto
      .createHmac('sha256', responseSecret)
      .update(canonicalMessage)
      .digest('hex');

    // 6. Timing-safe constant-time comparison
    const sigBuffer = Buffer.from(signature.toLowerCase().trim());
    const expectedSigBuffer = Buffer.from(expectedSignature.toLowerCase().trim());

    if (
      sigBuffer.length !== expectedSigBuffer.length ||
      !crypto.timingSafeEqual(sigBuffer, expectedSigBuffer)
    ) {
      logger.warn('[SOC-RESPONSE] Signature verification failed for response action.');
      throw ApiError.unauthorized('Invalid SOC response signature.');
    }

    next();
  } catch (error) {
    next(error);
  }
}
