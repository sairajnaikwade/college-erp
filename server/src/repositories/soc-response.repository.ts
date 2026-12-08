import { PoolClient } from 'pg';
import { getPool } from '../config/database';
import { AccountBlockRow } from './ip-blocklist.repository';

export interface SocResponseAuditRow {
  id: string;
  response_id: string;
  website_id: string;
  action: string;
  external_user_id: string;
  user_id: string | null;
  reason: string | null;
  severity: string | null;
  status: 'SUCCESS' | 'FAILED';
  failure_reason: string | null;
  request_timestamp: Date | null;
  nonce?: string | null;
  idempotency_key?: string | null;
  session_id?: string | null;
  payload_hash?: string | null;
  expires_at?: Date | null;
  processed_at: Date;
  created_at: Date;
}

export interface RecordSocAuditParams {
  responseId: string;
  websiteId: string;
  action: 'BLOCK_USER' | 'UNBLOCK_USER' | 'DIVERT_SESSION' | 'RELEASE_SESSION' | string;
  externalUserId: string;
  userId?: string | null;
  reason?: string;
  severity?: string;
  status: 'SUCCESS' | 'FAILED';
  failureReason?: string;
  requestTimestamp?: Date | null;
}

export interface SocBlockAccountParams {
  userId: string;
  websiteId: string;
  responseId: string;
  externalUserId: string;
  reason: string;
  initiator?: string;
  expiresAt?: Date | null;
  previousStatus?: string;
}

export class SocResponseRepository {
  /**
   * Finds an audit record by response_id for idempotency and replay detection.
   */
  public async findAuditByResponseId(responseId: string): Promise<SocResponseAuditRow | null> {
    const pool = getPool();
    const query = `
      SELECT *
      FROM soc_response_audit
      WHERE response_id = $1
      LIMIT 1;
    `;
    const res = await pool.query<SocResponseAuditRow>(query, [responseId.trim()]);
    return res.rows[0] || null;
  }

  /**
   * Finds any existing audit entries matching response_id, nonce, or idempotency_key.
   */
  public async findMatchingAudits(
    identifiers: { responseId?: string; nonce?: string; idempotencyKey?: string },
    client?: PoolClient
  ): Promise<SocResponseAuditRow[]> {
    const runner = client || getPool();
    const conditions: string[] = [];
    const params: string[] = [];

    if (identifiers.responseId) {
      params.push(identifiers.responseId.trim());
      conditions.push(`response_id = $${params.length}`);
    }
    if (identifiers.nonce) {
      params.push(identifiers.nonce.trim());
      conditions.push(`nonce = $${params.length}`);
    }
    if (identifiers.idempotencyKey) {
      params.push(identifiers.idempotencyKey.trim());
      conditions.push(`idempotency_key = $${params.length}`);
    }

    if (conditions.length === 0) return [];

    const query = `
      SELECT *
      FROM soc_response_audit
      WHERE ${conditions.join(' OR ')};
    `;
    const res = await runner.query<SocResponseAuditRow>(query, params);
    return res.rows;
  }

  /**
   * Records a response processing audit entry.
   */
  public async recordAudit(params: RecordSocAuditParams): Promise<SocResponseAuditRow> {
    const pool = getPool();
    const query = `
      INSERT INTO soc_response_audit (
        response_id,
        website_id,
        action,
        external_user_id,
        user_id,
        reason,
        severity,
        status,
        failure_reason,
        request_timestamp
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (response_id) DO UPDATE
        SET status = EXCLUDED.status,
            failure_reason = EXCLUDED.failure_reason,
            processed_at = NOW()
      RETURNING *;
    `;
    const res = await pool.query<SocResponseAuditRow>(query, [
      params.responseId.trim(),
      params.websiteId.trim(),
      params.action,
      params.externalUserId.trim(),
      params.userId || null,
      params.reason || null,
      params.severity || null,
      params.status,
      params.failureReason || null,
      params.requestTimestamp || null,
    ]);
    return res.rows[0];
  }

  /**
   * Finds the active SOC CoPilot block for a given user.
   */
  public async findActiveSocBlock(userId: string, websiteId?: string): Promise<AccountBlockRow | null> {
    const pool = getPool();
    let query = `
      SELECT *
      FROM account_blocklist
      WHERE user_id = $1
        AND initiator = 'SOC_COPILOT'
        AND status = 'ACTIVE'
    `;
    const params: any[] = [userId];
    if (websiteId) {
      query += ` AND website_id = $2`;
      params.push(websiteId);
    }
    query += ` ORDER BY created_at DESC LIMIT 1;`;

    const res = await pool.query<AccountBlockRow>(query, params);
    return res.rows[0] || null;
  }

  /**
   * Finds any block record matching a specific response_id.
   */
  public async findBlockByResponseId(responseId: string): Promise<AccountBlockRow | null> {
    const pool = getPool();
    const query = `
      SELECT *
      FROM account_blocklist
      WHERE response_id = $1
      LIMIT 1;
    `;
    const res = await pool.query<AccountBlockRow>(query, [responseId.trim()]);
    return res.rows[0] || null;
  }

  /**
   * Records a new active SOC account block.
   */
  public async recordSocBlock(params: SocBlockAccountParams): Promise<AccountBlockRow> {
    const pool = getPool();
    const query = `
      INSERT INTO account_blocklist (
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
      VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, $7, $8, $9)
      RETURNING *;
    `;
    const res = await pool.query<AccountBlockRow>(query, [
      params.userId,
      params.websiteId,
      params.reason,
      params.responseId,
      params.initiator || 'SOC_COPILOT',
      params.expiresAt || null,
      params.responseId,
      params.externalUserId,
      params.previousStatus || 'ACTIVE',
    ]);
    return res.rows[0];
  }

  /**
   * Revokes all active SOC block records for a given user.
   */
  public async revokeSocBlock(userId: string, websiteId?: string): Promise<boolean> {
    const pool = getPool();
    let query = `
      UPDATE account_blocklist
      SET status = 'REVOKED',
          unblocked_at = NOW(),
          updated_at = NOW()
      WHERE user_id = $1
        AND initiator = 'SOC_COPILOT'
        AND status = 'ACTIVE'
    `;
    const params: any[] = [userId];
    if (websiteId) {
      query += ` AND website_id = $2`;
      params.push(websiteId);
    }
    const res = await pool.query(query, params);
    return (res.rowCount ?? 0) > 0;
  }
}

export const socResponseRepository = new SocResponseRepository();
