import { PoolClient } from 'pg';
import { getPool } from '../config/database';
import { logger } from '../utils/logger';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SessionDiversionRow {
  id: string;
  session_id: string;
  user_id: string | null;
  website_id: string;
  incident_id: string;
  response_id: string;
  status: 'DIVERTED' | 'RELEASED';
  reason: string | null;
  severity: string | null;
  diverted_at: Date;
  released_at: Date | null;
  release_response_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export class DiversionRepository {
  // Ultra-fast in-memory cache for high-throughput API gateway middleware checks
  private activeDivertedSessions: Set<string> = new Set();
  private cacheInitialized = false;

  private async ensureCache(): Promise<void> {
    if (this.cacheInitialized) return;
    try {
      const pool = getPool();
      const res = await pool.query<{ session_id: string }>(
        `SELECT session_id FROM session_diversions WHERE status = 'DIVERTED'`
      );
      this.activeDivertedSessions.clear();
      for (const row of res.rows) {
        this.activeDivertedSessions.add(row.session_id);
      }
      this.cacheInitialized = true;
    } catch (err) {
      logger.warn('[DIVERSION-REPO] Failed to warm active diversions cache:', err);
    }
  }

  /**
   * Authoritative check if a session ID is actively diverted.
   * Always queries the indexed session_diversions table so multi-process or
   * rolled-back states never serve stale in-memory cache entries.
   */
  public async isSessionDiverted(sessionId: string): Promise<boolean> {
    if (!sessionId) return false;
    try {
      const pool = getPool();
      const res = await pool.query<{ id: string }>(
        `SELECT id FROM session_diversions WHERE session_id = $1 AND status = 'DIVERTED' LIMIT 1`,
        [sessionId]
      );
      if (res.rowCount && res.rowCount > 0) {
        this.activeDivertedSessions.add(sessionId);
        return true;
      }
      this.activeDivertedSessions.delete(sessionId);
      return false;
    } catch (err) {
      logger.error('[DIVERSION-REPO] Error checking diversion status:', err);
      return this.activeDivertedSessions.has(sessionId);
    }
  }

  public invalidateCache(sessionId: string): void {
    this.activeDivertedSessions.delete(sessionId);
  }

  public markCacheDiverted(sessionId: string): void {
    this.activeDivertedSessions.add(sessionId);
  }

  public markCacheReleased(sessionId: string): void {
    this.activeDivertedSessions.delete(sessionId);
  }

  /**
   * Retrieves full diversion record for a session ID.
   */
  public async getActiveDiversion(sessionId: string): Promise<SessionDiversionRow | null> {
    if (!sessionId) return null;
    const pool = getPool();
    const res = await pool.query<SessionDiversionRow>(
      `SELECT * FROM session_diversions WHERE session_id = $1 AND status = 'DIVERTED' LIMIT 1`,
      [sessionId]
    );
    return res.rows[0] || null;
  }

  /**
   * Finds diversion by SOC response ID (for idempotency checks).
   */
  public async findByResponseId(responseId: string): Promise<SessionDiversionRow | null> {
    if (!responseId) return null;
    const pool = getPool();
    const res = await pool.query<SessionDiversionRow>(
      `SELECT * FROM session_diversions WHERE response_id = $1 OR release_response_id = $1 LIMIT 1`,
      [responseId]
    );
    return res.rows[0] || null;
  }

  /**
   * Diverts a specific session to the honeypot portal.
   */
  public async divertSession(
    params: {
      sessionId: string;
      userId?: string;
      websiteId: string;
      incidentId: string;
      responseId: string;
      reason?: string;
      severity?: string;
    },
    client?: PoolClient
  ): Promise<SessionDiversionRow> {
    const db = client || getPool();
    const { sessionId, userId, websiteId, incidentId, responseId, reason, severity } = params;

    const query = `
      INSERT INTO session_diversions (
        session_id, user_id, website_id, incident_id, response_id, status, reason, severity, diverted_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, 'DIVERTED', $6, $7, NOW(), NOW())
      ON CONFLICT (session_id) DO UPDATE
        SET status = 'DIVERTED',
            website_id = EXCLUDED.website_id,
            incident_id = EXCLUDED.incident_id,
            response_id = EXCLUDED.response_id,
            reason = EXCLUDED.reason,
            severity = EXCLUDED.severity,
            diverted_at = NOW(),
            released_at = NULL,
            release_response_id = NULL,
            updated_at = NOW()
      RETURNING *;
    `;

    const res = await db.query<SessionDiversionRow>(query, [
      sessionId,
      userId || null,
      websiteId,
      incidentId,
      responseId,
      reason || 'Session diverted by SOC CoPilot honeypot policy',
      severity || 'HIGH',
    ]);

    // Update sessions table only when sessionId is a valid UUID (avoids aborting transaction on synthetic IDs)
    if (UUID_REGEX.test(sessionId)) {
      await db.query(
        `UPDATE sessions SET is_diverted = TRUE, diversion_incident_id = $1, diversion_response_id = $2 WHERE id = $3::uuid`,
        [incidentId, responseId, sessionId]
      );
    }

    if (!client) {
      this.activeDivertedSessions.add(sessionId);
    }
    logger.info(`[DIVERSION-REPO] Marked session ${sessionId} as DIVERTED (incident: ${incidentId})`);
    return res.rows[0];
  }

  /**
   * Releases an exact diverted session back to standard ERP access.
   */
  public async releaseSession(
    params: {
      sessionId: string;
      responseId: string;
      incidentId?: string;
      websiteId: string;
    },
    client?: PoolClient
  ): Promise<SessionDiversionRow | null> {
    const db = client || getPool();
    const { sessionId, responseId, websiteId } = params;

    const query = `
      UPDATE session_diversions
      SET status = 'RELEASED',
          released_at = NOW(),
          release_response_id = $1,
          updated_at = NOW()
      WHERE session_id = $2
        AND ($3::varchar IS NULL OR website_id = $3)
      RETURNING *;
    `;

    const res = await db.query<SessionDiversionRow>(query, [
      responseId,
      sessionId,
      websiteId,
    ]);

    if (UUID_REGEX.test(sessionId)) {
      await db.query(
        `UPDATE sessions SET is_diverted = FALSE WHERE id = $1::uuid`,
        [sessionId]
      );
    }

    if (!client) {
      this.activeDivertedSessions.delete(sessionId);
    }
    logger.info(`[DIVERSION-REPO] Released session ${sessionId} from honeypot diversion (responseId: ${responseId})`);
    return res.rows[0] || null;
  }
}

export const diversionRepository = new DiversionRepository();
