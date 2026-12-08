import crypto from 'crypto';
import { PoolClient } from 'pg';
import { getPool } from '../config/database';
import { userRepository, UserRow } from '../repositories/user.repository';
import { sessionRepository } from '../repositories/session.repository';
import { socResponseRepository, SocResponseAuditRow } from '../repositories/soc-response.repository';
import { diversionRepository } from '../repositories/diversion.repository';
import { env } from '../config/environment';
import { logger } from '../utils/logger';
import { telemetryService } from './telemetry.service';

export interface SocBlockUserDTO {
  response_id: string;
  action: 'BLOCK_USER';
  website_id: string;
  external_user_id: string;
  reason?: string;
  severity?: string;
  issued_at?: string;
  expires_at?: string;
}

export interface SocUnblockUserDTO {
  response_id: string;
  action: 'UNBLOCK_USER';
  website_id: string;
  external_user_id: string;
  reason?: string;
  severity?: string;
  issued_at?: string;
}

export interface SocDivertSessionDTO {
  response_id?: string;
  responseId?: string;
  id?: string;
  action?: string;
  command?: string;
  website_id?: string;
  websiteId?: string;
  incident_id?: string;
  incidentId?: string;
  source_incident_id?: string;
  user_id?: string;
  userId?: string;
  external_user_id?: string;
  session_id?: string;
  sessionId?: string;
  session_token?: string;
  reason?: string;
  severity?: string;
  issued_at?: string;
  expires_at?: string;
  expiresAt?: string;
  nonce?: string;
  idempotency_key?: string;
  idempotencyKey?: string;
}

export interface SocReleaseSessionDTO {
  response_id?: string;
  responseId?: string;
  id?: string;
  action?: string;
  command?: string;
  website_id?: string;
  websiteId?: string;
  incident_id?: string;
  incidentId?: string;
  source_incident_id?: string;
  user_id?: string;
  userId?: string;
  external_user_id?: string;
  session_id?: string;
  sessionId?: string;
  session_token?: string;
  reason?: string;
  issued_at?: string;
  expires_at?: string;
  expiresAt?: string;
  nonce?: string;
  idempotency_key?: string;
  idempotencyKey?: string;
}

export interface SocActionSuccessResponse {
  success: true;
  response_id?: string;
  action: 'BLOCK_USER' | 'UNBLOCK_USER' | 'DIVERT_SESSION' | 'RELEASE_SESSION' | 'DIVERT_HONEYPOT' | 'RELEASE_HONEYPOT' | string;
  status: 'APPLIED';
  external_user_id?: string;
  session_id?: string;
  user_id?: string;
  incident_id?: string;
  sessions_revoked?: number;
  applied_at?: string;
  released_at?: string;
  message: string;
}

export interface SocActionFailureResponse {
  success: false;
  response_id: string;
  status: 'FAILED';
  message: string;
}

export type SocActionResponse = SocActionSuccessResponse | SocActionFailureResponse;

export class SocResponseService {
  /**
   * Validates that the requested website ID belongs to this ERP configuration.
   *
   * Security Invariants:
   * 1. If SOC_COPILOT_WEBSITE_ID is explicitly configured, accept ONLY the exact configured
   *    ID or IDs in its comma-separated list (compared case-insensitively after trimming).
   * 2. Zero hardcoded IDs appended when an explicit environment configuration exists.
   * 3. If SOC_COPILOT_WEBSITE_ID is missing or empty, fail closed by default.
   * 4. Development-only fallback requires ALLOW_DEV_WEBSITE_FALLBACK=true and is strictly
   *    forbidden in production or staging.
   */
  public isWebsiteIdValid(requestWebsiteId: string): boolean {
    if (!requestWebsiteId || typeof requestWebsiteId !== 'string') return false;
    const reqClean = requestWebsiteId.trim().toUpperCase();

    // Read explicit environment variable
    const rawConfig = (process.env.SOC_COPILOT_WEBSITE_ID || '').trim();

    if (rawConfig) {
      const allowed = rawConfig
        .split(',')
        .map((w) => w.trim().toUpperCase())
        .filter(Boolean);
      return allowed.includes(reqClean);
    }

    // Fail closed by default if SOC_COPILOT_WEBSITE_ID is not configured.
    // Development fallback is ONLY allowed in local dev mode when explicitly enabled.
    if (env.isDevelopment && !env.isStaging && process.env.ALLOW_DEV_WEBSITE_FALLBACK === 'true') {
      return ['ERP-COLLEGE-DEV', 'WEB-001'].includes(reqClean);
    }

    return false;
  }

  /**
   * Securely blocks an ERP user account upon SOC CoPilot incident command.
   */
  public async blockUser(dto: SocBlockUserDTO): Promise<SocActionResponse> {
    const responseId = (dto.response_id || '').trim();
    const websiteId = (dto.website_id || '').trim();
    const externalUserId = (dto.external_user_id || '').trim();
    const action = dto.action;
    const reason = dto.reason || 'Critical incident acknowledgement timeout exceeded';
    const severity = dto.severity || 'CRITICAL';
    const issuedAt = dto.issued_at ? new Date(dto.issued_at) : new Date();
    const expiresAt = dto.expires_at ? new Date(dto.expires_at) : null;

    // 1. Validate required fields
    if (!responseId || !websiteId || !externalUserId || action !== 'BLOCK_USER') {
      return {
        success: false,
        response_id: responseId || 'unknown',
        status: 'FAILED',
        message: 'Invalid request: response_id, website_id, external_user_id, and action=BLOCK_USER are required.',
      };
    }

    // 2. Validate website ID
    if (!this.isWebsiteIdValid(websiteId)) {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'BLOCK_USER',
        externalUserId,
        reason,
        severity,
        status: 'FAILED',
        failureReason: `Website ID '${websiteId}' does not belong to configured ERP instance.`,
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: `Website ID '${websiteId}' does not match configured ERP integration.`,
      };
    }

    // 3. Idempotency & Replay Check
    const existingAudit = await socResponseRepository.findAuditByResponseId(responseId);
    if (existingAudit) {
      if (existingAudit.action !== 'BLOCK_USER' || existingAudit.external_user_id !== externalUserId) {
        logger.warn(`[SOC-RESPONSE] Replay attack or response_id conflict: ${responseId}`);
        return {
          success: false,
          response_id: responseId,
          status: 'FAILED',
          message: `Replay error: response_id '${responseId}' has already been processed with different parameters.`,
        };
      }
      if (existingAudit.status === 'SUCCESS') {
        logger.info(`[SOC-RESPONSE] Idempotent retry for already processed block response_id: ${responseId}`);
        return {
          success: true,
          action: 'BLOCK_USER',
          status: 'APPLIED',
          external_user_id: externalUserId,
          applied_at: existingAudit.processed_at ? new Date(existingAudit.processed_at).toISOString() : new Date().toISOString(),
          message: 'User account successfully suspended',
        };
      }
    }

    // 4. Resolve the user using external user ID mapping
    let user: UserRow | null = null;
    try {
      user = await userRepository.findAccountByExternalId(externalUserId);
    } catch (err: any) {
      if (err.message?.includes('Ambiguous')) {
        await socResponseRepository.recordAudit({
          responseId,
          websiteId,
          action: 'BLOCK_USER',
          externalUserId,
          reason,
          severity,
          status: 'FAILED',
          failureReason: err.message,
          requestTimestamp: issuedAt,
        });

        return {
          success: false,
          response_id: responseId,
          status: 'FAILED',
          message: err.message,
        };
      }
      throw err;
    }

    if (!user) {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'BLOCK_USER',
        externalUserId,
        reason,
        severity,
        status: 'FAILED',
        failureReason: `Account '${externalUserId}' could not be located in ERP.`,
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: `Account '${externalUserId}' could not be blocked: user not found.`,
      };
    }

    // 5. Check eligibility: never overwrite an independently disabled or suspended account
    if (user.account_status === 'DISABLED' || user.account_status === 'LOCKED') {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'BLOCK_USER',
        externalUserId,
        userId: user.id,
        reason,
        severity,
        status: 'FAILED',
        failureReason: `Account is independently ${user.account_status.toLowerCase()} and cannot be modified by SOC.`,
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: `Account is independently ${user.account_status.toLowerCase()} and cannot be modified by SOC.`,
      };
    }

    // 6. If already SOC_BLOCKED, ensure all active sessions are revoked and return idempotent success
    if (user.account_status === 'SOC_BLOCKED') {
      await sessionRepository.revokeAllUserSessions(user.id);
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'BLOCK_USER',
        externalUserId,
        userId: user.id,
        reason,
        severity,
        status: 'SUCCESS',
        requestTimestamp: issuedAt,
      });

      return {
        success: true,
        response_id: responseId,
        action: 'BLOCK_USER',
        status: 'APPLIED',
        external_user_id: externalUserId,
        applied_at: new Date().toISOString(),
        message: 'User account successfully suspended and active sessions revoked',
      };
    }

    // 7. Atomic Database Transaction: enforce block, revoke sessions, store blocklist & audit
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      // Update user status to SOC_BLOCKED
      await client.query(
        `UPDATE users SET account_status = 'SOC_BLOCKED', updated_at = NOW() WHERE id = $1;`,
        [user.id]
      );

      // Revoke all active sessions
      const revokeRes = await client.query(
        `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL;`,
        [user.id]
      );
      const sessionsRevoked = revokeRes.rowCount ?? 0;

      // Insert account block record
      await client.query(
        `INSERT INTO account_blocklist (
          user_id,
          website_id,
          reason,
          source_incident_id,
          initiator,
          status,
          expires_at,
          response_id,
          external_user_id,
          previous_status
        )
        VALUES ($1, $2, $3, $4, 'SOC_COPILOT', 'ACTIVE', $5, $6, $7, $8);`,
        [
          user.id,
          websiteId,
          reason,
          responseId,
          expiresAt,
          responseId,
          externalUserId,
          user.account_status,
        ]
      );

      // Insert audit record
      await client.query(
        `INSERT INTO soc_response_audit (
          response_id,
          website_id,
          action,
          external_user_id,
          user_id,
          reason,
          severity,
          status,
          request_timestamp,
          processed_at
        )
        VALUES ($1, $2, 'BLOCK_USER', $3, $4, $5, $6, 'SUCCESS', $7, NOW())
        ON CONFLICT (response_id) DO UPDATE
          SET status = 'SUCCESS', processed_at = NOW();`,
        [responseId, websiteId, externalUserId, user.id, reason, severity, issuedAt]
      );

      await client.query('COMMIT');

      // 8. Telemetry event
      telemetryService.emit({
        eventType: 'ACCOUNT_LOCKED',
        result: 'SUCCESS',
        userId: user.id,
        userRole: user.role,
        resourceType: 'USER',
        resourceId: user.id,
        metadata: {
          reason,
          source: 'SOC_COPILOT',
          responseId,
          externalUserId,
          websiteId,
        },
      });

      logger.info(
        `[SOC-RESPONSE] Successfully blocked account ${user.username} (${externalUserId}) on website ${websiteId}`
      );

      return {
        success: true,
        response_id: responseId,
        action: 'BLOCK_USER',
        status: 'APPLIED',
        external_user_id: externalUserId,
        sessions_revoked: sessionsRevoked,
        applied_at: new Date().toISOString(),
        message: 'User account successfully suspended and active sessions revoked',
      };
    } catch (err: any) {
      await client.query('ROLLBACK');
      logger.error('[SOC-RESPONSE] Failed to execute account block transaction:', err);

      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'BLOCK_USER',
        externalUserId,
        userId: user.id,
        reason,
        severity,
        status: 'FAILED',
        failureReason: err?.message || 'Database transaction error',
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: 'Account could not be blocked.',
      };
    } finally {
      client.release();
    }
  }

  /**
   * Securely unblocks an ERP user account upon SOC CoPilot incident command.
   */
  public async unblockUser(dto: SocUnblockUserDTO): Promise<SocActionResponse> {
    const responseId = (dto.response_id || '').trim();
    const websiteId = (dto.website_id || '').trim();
    const externalUserId = (dto.external_user_id || '').trim();
    const action = dto.action;
    const reason = dto.reason || 'Unblock requested by authorized Client Admin';
    const severity = dto.severity || 'CRITICAL';
    const issuedAt = dto.issued_at ? new Date(dto.issued_at) : new Date();

    // 1. Validate required fields
    if (!responseId || !websiteId || !externalUserId || action !== 'UNBLOCK_USER') {
      return {
        success: false,
        response_id: responseId || 'unknown',
        status: 'FAILED',
        message: 'Invalid request: response_id, website_id, external_user_id, and action=UNBLOCK_USER are required.',
      };
    }

    // 2. Validate website ID
    if (!this.isWebsiteIdValid(websiteId)) {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'UNBLOCK_USER',
        externalUserId,
        reason,
        severity,
        status: 'FAILED',
        failureReason: `Website ID '${websiteId}' does not belong to configured ERP instance.`,
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: `Website ID '${websiteId}' does not match configured ERP integration.`,
      };
    }

    // 3. Idempotency & Replay Check
    const existingAudit = await socResponseRepository.findAuditByResponseId(responseId);
    if (existingAudit) {
      if (existingAudit.action !== 'UNBLOCK_USER' || existingAudit.external_user_id !== externalUserId) {
        logger.warn(`[SOC-RESPONSE] Replay attack or response_id conflict: ${responseId}`);
        return {
          success: false,
          response_id: responseId,
          status: 'FAILED',
          message: `Replay error: response_id '${responseId}' has already been processed with different parameters.`,
        };
      }
      if (existingAudit.status === 'SUCCESS') {
        logger.info(`[SOC-RESPONSE] Idempotent retry for already processed unblock response_id: ${responseId}`);
        return {
          success: true,
          action: 'UNBLOCK_USER',
          status: 'APPLIED',
          external_user_id: externalUserId,
          applied_at: existingAudit.processed_at ? new Date(existingAudit.processed_at).toISOString() : new Date().toISOString(),
          message: 'User account successfully unblocked',
        };
      }
    }

    // 4. Resolve the user using external user ID mapping
    let user: UserRow | null = null;
    try {
      user = await userRepository.findAccountByExternalId(externalUserId);
    } catch (err: any) {
      if (err.message?.includes('Ambiguous')) {
        await socResponseRepository.recordAudit({
          responseId,
          websiteId,
          action: 'UNBLOCK_USER',
          externalUserId,
          reason,
          severity,
          status: 'FAILED',
          failureReason: err.message,
          requestTimestamp: issuedAt,
        });

        return {
          success: false,
          response_id: responseId,
          status: 'FAILED',
          message: err.message,
        };
      }
      throw err;
    }

    if (!user) {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'UNBLOCK_USER',
        externalUserId,
        reason,
        severity,
        status: 'FAILED',
        failureReason: `Account '${externalUserId}' could not be located in ERP.`,
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: `Account '${externalUserId}' could not be unblocked: user not found.`,
      };
    }

    // 5. Check if user is currently blocked by SOC CoPilot
    const activeBlock = await socResponseRepository.findActiveSocBlock(user.id, websiteId);

    // If account was disabled or locked independently, refuse to activate
    if (user.account_status === 'DISABLED' || user.account_status === 'LOCKED') {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'UNBLOCK_USER',
        externalUserId,
        userId: user.id,
        reason,
        severity,
        status: 'FAILED',
        failureReason: 'Account was not blocked by SOC CoPilot and cannot be reactivated.',
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: 'Account was not blocked by SOC CoPilot and cannot be reactivated.',
      };
    }

    // If account is already ACTIVE and no active SOC block, return idempotent success
    if (user.account_status === 'ACTIVE' && !activeBlock) {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'UNBLOCK_USER',
        externalUserId,
        userId: user.id,
        reason,
        severity,
        status: 'SUCCESS',
        requestTimestamp: issuedAt,
      });

      return {
        success: true,
        action: 'UNBLOCK_USER',
        status: 'APPLIED',
        external_user_id: externalUserId,
        applied_at: new Date().toISOString(),
        message: 'User account successfully unblocked',
      };
    }

    // 6. Only accounts that were blocked by SOC CoPilot may be unblocked
    if (user.account_status !== 'SOC_BLOCKED' && !activeBlock) {
      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'UNBLOCK_USER',
        externalUserId,
        userId: user.id,
        reason,
        severity,
        status: 'FAILED',
        failureReason: 'No active SOC CoPilot block found for this account.',
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: 'Account could not be unblocked: no active SOC block found.',
      };
    }

    // Determine target unblocked status (default ACTIVE, never override to disabled/locked)
    const priorStatus = activeBlock?.previous_status === 'ACTIVE' ? 'ACTIVE' : 'ACTIVE';

    // 7. Atomic Database Transaction: restore status, revoke block record, record audit
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      // Update user status back to ACTIVE
      await client.query(
        `UPDATE users SET account_status = $1, updated_at = NOW() WHERE id = $2;`,
        [priorStatus, user.id]
      );

      // Revoke active block records
      await client.query(
        `UPDATE account_blocklist
         SET status = 'REVOKED', unblocked_at = NOW(), updated_at = NOW()
         WHERE user_id = $1 AND initiator = 'SOC_COPILOT' AND status = 'ACTIVE';`,
        [user.id]
      );

      // Record audit
      await client.query(
        `INSERT INTO soc_response_audit (
          response_id,
          website_id,
          action,
          external_user_id,
          user_id,
          reason,
          severity,
          status,
          request_timestamp,
          processed_at
        )
        VALUES ($1, $2, 'UNBLOCK_USER', $3, $4, $5, $6, 'SUCCESS', $7, NOW())
        ON CONFLICT (response_id) DO UPDATE
          SET status = 'SUCCESS', processed_at = NOW();`,
        [responseId, websiteId, externalUserId, user.id, reason, severity, issuedAt]
      );

      await client.query('COMMIT');

      // Telemetry event
      telemetryService.emit({
        eventType: 'ACCOUNT_UNLOCKED',
        result: 'SUCCESS',
        userId: user.id,
        userRole: user.role,
        resourceType: 'USER',
        resourceId: user.id,
        metadata: {
          reason,
          source: 'SOC_COPILOT',
          responseId,
          externalUserId,
          websiteId,
        },
      });

      logger.info(
        `[SOC-RESPONSE] Successfully unblocked account ${user.username} (${externalUserId}) on website ${websiteId}`
      );

      return {
        success: true,
        action: 'UNBLOCK_USER',
        status: 'APPLIED',
        external_user_id: externalUserId,
        applied_at: new Date().toISOString(),
        message: 'User account successfully unblocked',
      };
    } catch (err: any) {
      await client.query('ROLLBACK');
      logger.error('[SOC-RESPONSE] Failed to execute account unblock transaction:', err);

      await socResponseRepository.recordAudit({
        responseId,
        websiteId,
        action: 'UNBLOCK_USER',
        externalUserId,
        userId: user.id,
        reason,
        severity,
        status: 'FAILED',
        failureReason: err?.message || 'Database transaction error',
        requestTimestamp: issuedAt,
      });

      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: 'Account could not be unblocked.',
      };
    } finally {
      client.release();
    }
  }

  private parseCommandExpiry(
    rawExpiry: unknown
  ): { valid: true; date: Date } | { valid: false; message: string } {
    if (typeof rawExpiry !== 'string' || !rawExpiry.trim()) {
      return {
        valid: false,
        message: 'Missing required field: expires_at',
      };
    }

    const trimmed = rawExpiry.trim();
    const parsedMs = /^\d+(\.\d+)?$/.test(trimmed)
      ? (() => {
          const n = parseFloat(trimmed);
          return n < 1e11 ? Math.floor(n * 1000) : Math.floor(n);
        })()
      : Date.parse(trimmed);

    if (Number.isNaN(parsedMs)) {
      return {
        valid: false,
        message: 'Invalid expires_at timestamp format',
      };
    }

    if (Date.now() > parsedMs) {
      return {
        valid: false,
        message: `Command expired at ${new Date(parsedMs).toISOString()}`,
      };
    }

    return { valid: true, date: new Date(parsedMs) };
  }

  private computeCommandPayloadHash(parts: {
    action: string;
    websiteId: string;
    sessionId: string;
    userId: string;
    incidentId: string;
  }): string {
    return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  }

  private async acquireCommandLocks(
    client: PoolClient,
    identifiers: { responseId: string; nonce?: string; idempotencyKey?: string }
  ): Promise<void> {
    const keys = [
      `response:${identifiers.responseId}`,
      ...(identifiers.nonce ? [`nonce:${identifiers.nonce}`] : []),
      ...(identifiers.idempotencyKey ? [`idemp:${identifiers.idempotencyKey}`] : []),
    ].sort();

    for (const key of keys) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1));`, [key]);
    }
  }

  private async evaluateCommandReplay(
    client: PoolClient,
    params: {
      responseId: string;
      nonce?: string;
      idempotencyKey?: string;
      action: string;
      sessionId: string;
      payloadHash: string;
    }
  ): Promise<
    | { kind: 'NEW' }
    | { kind: 'IDEMPOTENT'; audit: SocResponseAuditRow }
    | { kind: 'CONFLICT'; message: string }
  > {
    const matches = await socResponseRepository.findMatchingAudits(
      {
        responseId: params.responseId,
        nonce: params.nonce,
        idempotencyKey: params.idempotencyKey,
      },
      client
    );

    if (matches.length === 0) {
      return { kind: 'NEW' };
    }

    if (matches.length > 1) {
      return {
        kind: 'CONFLICT',
        message: 'Replay error: identifiers conflict across previously processed commands.',
      };
    }

    const existing = matches[0];
    const sameIdentifiers =
      existing.response_id === params.responseId &&
      (!params.nonce || !existing.nonce || existing.nonce === params.nonce) &&
      (!params.idempotencyKey ||
        !existing.idempotency_key ||
        existing.idempotency_key === params.idempotencyKey);

    const samePayload =
      existing.status === 'SUCCESS' &&
      existing.action === params.action &&
      (!existing.session_id || existing.session_id === params.sessionId) &&
      (!existing.payload_hash || existing.payload_hash === params.payloadHash);

    if (sameIdentifiers && samePayload) {
      return { kind: 'IDEMPOTENT', audit: existing };
    }

    return {
      kind: 'CONFLICT',
      message:
        'Replay error: response_id, nonce, or idempotency_key has already been used with a different payload.',
    };
  }

  /**
   * Securely diverts an exact browser session to the Honeypot Decoy Portal upon SOC CoPilot incident command.
   * Target: WEB-003 only.
   */
  public async divertSession(dto: SocDivertSessionDTO): Promise<SocActionResponse> {
    const responseId = (dto.response_id || dto.responseId || dto.id || '').trim();
    const websiteId = (dto.website_id || dto.websiteId || '').trim();
    const sessionId = (dto.session_id || dto.sessionId || dto.session_token || '').trim();
    const incidentId = (dto.incident_id || dto.incidentId || dto.source_incident_id || responseId).trim();
    const userId = (dto.user_id || dto.userId || dto.external_user_id || '').trim();
    const action = (dto.action || dto.command || 'DIVERT_HONEYPOT').trim();
    const reason = dto.reason || 'Incident investigation diversion policy triggered';
    const severity = dto.severity || 'HIGH';
    const issuedAt = dto.issued_at ? new Date(dto.issued_at) : new Date();
    const nonce = (dto.nonce || '').trim() || undefined;
    const idempotencyKey = (dto.idempotency_key || dto.idempotencyKey || '').trim() || undefined;

    // 1. Validate required fields
    if (!responseId || !websiteId || !sessionId) {
      return {
        success: false,
        response_id: responseId || 'UNKNOWN',
        status: 'FAILED',
        message: 'Missing required fields: response_id, website_id, session_id',
      };
    }

    // 2. Validate website ID strictly (WEB-003 only)
    if (!this.isWebsiteIdValid(websiteId)) {
      logger.warn(`[SOC-RESPONSE] Rejected diversion command: unauthorized website_id '${websiteId}'`);
      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: `Website ID '${websiteId}' is not authorized for this ERP instance (expected WEB-003).`,
      };
    }

    // 3. Validate command expiry (reject missing, malformed, or expired expires_at)
    const expiryCheck = this.parseCommandExpiry(dto.expires_at ?? dto.expiresAt);
    if (!expiryCheck.valid) {
      logger.warn(`[SOC-RESPONSE] Rejected diversion command ${responseId}: ${expiryCheck.message}`);
      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: expiryCheck.message,
      };
    }

    const payloadHash = this.computeCommandPayloadHash({
      action,
      websiteId,
      sessionId,
      userId,
      incidentId,
    });

    // 4. Resolve internal user_id if possible
    let resolvedUserId: string | null = null;
    if (userId) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
      const user = isUuid
        ? await userRepository.findById(userId)
        : await userRepository.findByEmailOrUsername(userId);
      if (user) resolvedUserId = user.id;
    }

    // 5. Execute exact-session diversion with atomic advisory-locked replay protection
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await this.acquireCommandLocks(client, { responseId, nonce, idempotencyKey });

      const replayCheck = await this.evaluateCommandReplay(client, {
        responseId,
        nonce,
        idempotencyKey,
        action,
        sessionId,
        payloadHash,
      });

      if (replayCheck.kind === 'CONFLICT') {
        await client.query('ROLLBACK');
        logger.warn(`[SOC-RESPONSE] ${replayCheck.message} (response_id: ${responseId})`);
        return {
          success: false,
          response_id: responseId,
          status: 'FAILED',
          message: replayCheck.message,
        };
      }

      if (replayCheck.kind === 'IDEMPOTENT') {
        await client.query('COMMIT');
        logger.info(`[SOC-RESPONSE] Replay detected for response_id ${responseId}: returning idempotent success`);
        return {
          success: true,
          response_id: replayCheck.audit.response_id,
          action: action,
          status: 'APPLIED',
          session_id: sessionId,
          user_id: replayCheck.audit.user_id || userId,
          incident_id: incidentId,
          applied_at: replayCheck.audit.processed_at.toISOString(),
          message: 'Session diversion already applied (idempotent)',
        };
      }

      const diversion = await diversionRepository.divertSession(
        {
          sessionId,
          userId: resolvedUserId || undefined,
          websiteId,
          incidentId,
          responseId,
          reason,
          severity,
        },
        client
      );

      // 6. Record audit atomically in same transaction
      await client.query(
        `INSERT INTO soc_response_audit (
          response_id,
          website_id,
          action,
          external_user_id,
          user_id,
          reason,
          severity,
          status,
          request_timestamp,
          nonce,
          idempotency_key,
          session_id,
          payload_hash,
          expires_at,
          processed_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'SUCCESS', $8, $9, $10, $11, $12, $13, NOW());`,
        [
          responseId,
          websiteId,
          action || 'DIVERT_SESSION',
          userId || sessionId,
          resolvedUserId || null,
          reason,
          severity,
          issuedAt,
          nonce || null,
          idempotencyKey || null,
          sessionId,
          payloadHash,
          expiryCheck.date,
        ]
      );

      await client.query('COMMIT');
      diversionRepository.markCacheDiverted(sessionId);

      // 7. Emit Honeypot Telemetry
      telemetryService.emit({
        eventType: 'HONEYPOT_SESSION_STARTED',
        result: 'ALLOWED',
        userId: resolvedUserId || 'diverted-user',
        userRole: 'STUDENT',
        targetModule: 'honeypot',
        resourceType: 'SESSION',
        resourceId: sessionId,
        detectionReason: `Session ${sessionId} diverted to honeypot portal upon SOC command ${responseId} (incident: ${incidentId}).`,
        severity: 'HIGH',
        isDemo: true,
        metadata: {
          website_id: websiteId,
          sessionId,
          incidentId,
          responseId,
          reason,
          divertedAt: diversion.diverted_at.toISOString(),
        },
      });

      logger.info(`[SOC-RESPONSE] Session ${sessionId} successfully diverted to honeypot (incident: ${incidentId})`);

      return {
        success: true,
        response_id: responseId,
        action: action,
        status: 'APPLIED',
        session_id: sessionId,
        user_id: resolvedUserId || userId || 'unknown',
        incident_id: incidentId,
        applied_at: diversion.diverted_at.toISOString(),
        message: 'Session diverted to honeypot portal successfully',
      };
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      diversionRepository.invalidateCache(sessionId);
      logger.error(`[SOC-RESPONSE] Error diverting session ${sessionId}:`, err);
      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: err?.message || 'Database error during session diversion',
      };
    } finally {
      client.release();
    }
  }

  /**
   * Securely releases an exact diverted session from the Honeypot Decoy Portal upon SOC analyst command.
   * Target: WEB-003 only.
   */
  public async releaseSession(dto: SocReleaseSessionDTO): Promise<SocActionResponse> {
    const responseId = (dto.response_id || dto.responseId || dto.id || '').trim();
    const websiteId = (dto.website_id || dto.websiteId || '').trim();
    const sessionId = (dto.session_id || dto.sessionId || dto.session_token || '').trim();
    const incidentId = (dto.incident_id || dto.incidentId || dto.source_incident_id || '').trim();
    const userId = (dto.user_id || dto.userId || dto.external_user_id || '').trim();
    const action = (dto.action || dto.command || 'RELEASE_HONEYPOT').trim();
    const issuedAt = dto.issued_at ? new Date(dto.issued_at) : new Date();
    const nonce = (dto.nonce || '').trim() || undefined;
    const idempotencyKey = (dto.idempotency_key || dto.idempotencyKey || '').trim() || undefined;

    // 1. Validate required fields
    if (!responseId || !websiteId || !sessionId) {
      return {
        success: false,
        response_id: responseId || 'UNKNOWN',
        status: 'FAILED',
        message: 'Missing required fields: response_id, website_id, session_id',
      };
    }

    // 2. Validate website ID strictly (WEB-003 only)
    if (!this.isWebsiteIdValid(websiteId)) {
      logger.warn(`[SOC-RESPONSE] Rejected release command: unauthorized website_id '${websiteId}'`);
      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: `Website ID '${websiteId}' is not authorized for this ERP instance (expected WEB-003).`,
      };
    }

    // 3. Validate command expiry (reject missing, malformed, or expired expires_at)
    const expiryCheck = this.parseCommandExpiry(dto.expires_at ?? dto.expiresAt);
    if (!expiryCheck.valid) {
      logger.warn(`[SOC-RESPONSE] Rejected release command ${responseId}: ${expiryCheck.message}`);
      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: expiryCheck.message,
      };
    }

    const payloadHash = this.computeCommandPayloadHash({
      action,
      websiteId,
      sessionId,
      userId,
      incidentId,
    });

    // 4. Execute release inside atomic advisory-locked transaction
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await this.acquireCommandLocks(client, { responseId, nonce, idempotencyKey });

      const replayCheck = await this.evaluateCommandReplay(client, {
        responseId,
        nonce,
        idempotencyKey,
        action,
        sessionId,
        payloadHash,
      });

      if (replayCheck.kind === 'CONFLICT') {
        await client.query('ROLLBACK');
        logger.warn(`[SOC-RESPONSE] ${replayCheck.message} (response_id: ${responseId})`);
        return {
          success: false,
          response_id: responseId,
          status: 'FAILED',
          message: replayCheck.message,
        };
      }

      if (replayCheck.kind === 'IDEMPOTENT') {
        await client.query('COMMIT');
        return {
          success: true,
          response_id: replayCheck.audit.response_id,
          action: action,
          status: 'APPLIED',
          session_id: sessionId,
          released_at: replayCheck.audit.processed_at.toISOString(),
          message: 'Session release already applied (idempotent)',
        };
      }

      // Check if session is currently diverted
      const isCurrentlyDiverted = await diversionRepository.isSessionDiverted(sessionId);
      if (!isCurrentlyDiverted) {
        await client.query('ROLLBACK');
        return {
          success: false,
          response_id: responseId,
          status: 'FAILED',
          message: `Session '${sessionId}' is not currently diverted.`,
        };
      }

      const released = await diversionRepository.releaseSession(
        {
          sessionId,
          responseId,
          incidentId: incidentId || undefined,
          websiteId,
        },
        client
      );

      // 6. Record audit atomically in same transaction
      await client.query(
        `INSERT INTO soc_response_audit (
          response_id,
          website_id,
          action,
          external_user_id,
          user_id,
          reason,
          status,
          request_timestamp,
          nonce,
          idempotency_key,
          session_id,
          payload_hash,
          expires_at,
          processed_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'SUCCESS', $7, $8, $9, $10, $11, $12, NOW());`,
        [
          responseId,
          websiteId,
          action || 'RELEASE_SESSION',
          released?.user_id || sessionId,
          released?.user_id || null,
          dto.reason || 'SOC Analyst released diverted session',
          issuedAt,
          nonce || null,
          idempotencyKey || null,
          sessionId,
          payloadHash,
          expiryCheck.date,
        ]
      );

      await client.query('COMMIT');
      diversionRepository.markCacheReleased(sessionId);

      // 7. Emit Honeypot Telemetry
      telemetryService.emit({
        eventType: 'HONEYPOT_SESSION_ENDED',
        result: 'SUCCESS',
        userId: released?.user_id || 'released-user',
        userRole: 'STUDENT',
        targetModule: 'honeypot',
        resourceType: 'SESSION',
        resourceId: sessionId,
        detectionReason: `Session ${sessionId} released from honeypot portal by SOC analyst command ${responseId}.`,
        severity: 'LOW',
        isDemo: true,
        metadata: {
          website_id: websiteId,
          sessionId,
          responseId,
          incidentId: incidentId || released?.incident_id,
          releasedAt: new Date().toISOString(),
        },
      });

      logger.info(`[SOC-RESPONSE] Session ${sessionId} successfully released from honeypot (responseId: ${responseId})`);

      return {
        success: true,
        response_id: responseId,
        action: action,
        status: 'APPLIED',
        session_id: sessionId,
        released_at: new Date().toISOString(),
        message: 'Session successfully released from honeypot portal',
      };
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      logger.error(`[SOC-RESPONSE] Error releasing session ${sessionId}:`, err);
      return {
        success: false,
        response_id: responseId,
        status: 'FAILED',
        message: err?.message || 'Database error during session release',
      };
    } finally {
      client.release();
    }
  }
}

export const socResponseService = new SocResponseService();
