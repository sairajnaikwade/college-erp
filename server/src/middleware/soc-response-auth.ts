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
    const responseSecret = env.socResponseSecret || env.socCopilotSecret;

    if (!responseSecret) {
      logger.error('[SOC-RESPONSE] Missing SOC_RESPONSE_SECRET (or SOC_COPILOT_SECRET) in environment.');
      throw ApiError.internal('SOC response authentication secret is not configured on this server.');
    }

    // 1. Extract required headers (case-insensitive in Express)
    const rawTimestamp = (req.headers['x-soc-timestamp'] as string) || '';
    const rawSignature = (req.headers['x-soc-signature'] as string) || '';

    const timestamp = rawTimestamp.trim();
    const signature = rawSignature.trim();

    if (!timestamp || !signature) {
      throw ApiError.unauthorized(
        'Missing required SOC authentication headers (X-SOC-Timestamp, X-SOC-Signature).'
      );
    }

    // 2. Timestamp validity / replay protection (5-minute window)
    // Contract expects Unix epoch seconds (e.g. 1764402800) or ISO string
    let reqTimeMs: number;
    if (/^\d+(\.\d+)?$/.test(timestamp)) {
      const num = parseFloat(timestamp);
      // If seconds (< 1e11, i.e. before year 5138), convert to milliseconds
      reqTimeMs = num < 1e11 ? Math.floor(num * 1000) : Math.floor(num);
    } else {
      reqTimeMs = new Date(timestamp).getTime();
    }

    if (isNaN(reqTimeMs)) {
      throw ApiError.badRequest('Invalid X-SOC-Timestamp header. Expected Unix epoch seconds or ISO 8601.');
    }

    const now = Date.now();
    if (Math.abs(now - reqTimeMs) > MAX_TIMESTAMP_SKEW_MS) {
      logger.warn(
        `[SOC-RESPONSE] Timestamp expired or outside 5-minute validity window. Request time: ${new Date(
          reqTimeMs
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

    // 5. Verification against candidate secrets & key derivations (raw & sha256-derived)
    const candidateSecrets: string[] = [responseSecret];
    if (env.socCopilotSecret && env.socCopilotSecret !== responseSecret) {
      candidateSecrets.push(env.socCopilotSecret);
    }

    const sigBuffer = Buffer.from(signature.toLowerCase(), 'utf8');
    let isValid = false;

    for (const sec of candidateSecrets) {
      // 5a. Direct raw secret HMAC-SHA256
      const directSig = crypto.createHmac('sha256', sec).update(canonicalMessage, 'utf8').digest('hex');
      const directBuf = Buffer.from(directSig.toLowerCase(), 'utf8');
      if (directBuf.length === sigBuffer.length && crypto.timingSafeEqual(directBuf, sigBuffer)) {
        isValid = true;
        break;
      }

      // 5b. SHA256-derived key HMAC-SHA256 (canonical contract)
      const derivedKey = crypto.createHash('sha256').update(sec).digest('hex');
      const derivedSig = crypto.createHmac('sha256', derivedKey).update(canonicalMessage, 'utf8').digest('hex');
      const derivedBuf = Buffer.from(derivedSig.toLowerCase(), 'utf8');
      if (derivedBuf.length === sigBuffer.length && crypto.timingSafeEqual(derivedBuf, sigBuffer)) {
        isValid = true;
        break;
      }
    }

    if (!isValid) {
      logger.warn('[SOC-RESPONSE] Signature verification failed for response action.');
      throw ApiError.unauthorized('Invalid SOC response signature.');
    }

    next();
  } catch (error) {
    next(error);
  }
}
