import { getPool } from '../config/database';
import { logger } from '../utils/logger';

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
   * Fast check if a session ID is actively diverted.
   */
  public async isSessionDiverted(sessionId: string): Promise<boolean> {
    if (!sessionId) return false;
    await this.ensureCache();
    if (this.activeDivertedSessions.has(sessionId)) {
      return true;
    }

    // Direct database fallback if not in cache (e.g. multi-process or cold start)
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
    } catch (err) {
      logger.error('[DIVERSION-REPO] Error checking diversion status:', err);
    }
    return false;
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
  public async divertSession(params: {
    sessionId: string;
    userId?: string;
    websiteId: string;
    incidentId: string;
    responseId: string;
    reason?: string;
    severity?: string;
  }): Promise<SessionDiversionRow> {
    const pool = getPool();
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

    const res = await pool.query<SessionDiversionRow>(query, [
      sessionId,
      userId || null,
      websiteId,
      incidentId,
      responseId,
      reason || 'Session diverted by SOC CoPilot honeypot policy',
      severity || 'HIGH',
    ]);

    // Also update sessions table if session exists
    try {
      await pool.query(
        `UPDATE sessions SET is_diverted = TRUE, diversion_incident_id = $1, diversion_response_id = $2 WHERE id = $3::uuid`,
        [incidentId, responseId, sessionId]
      );
    } catch {
      // sessionId might be string or not in sessions table; non-fatal
    }

    this.activeDivertedSessions.add(sessionId);
    logger.info(`[DIVERSION-REPO] Marked session ${sessionId} as DIVERTED (incident: ${incidentId})`);
    return res.rows[0];
  }

  /**
   * Releases an exact diverted session back to standard ERP access.
   */
  public async releaseSession(params: {
    sessionId: string;
    responseId: string;
    incidentId?: string;
    websiteId: string;
  }): Promise<SessionDiversionRow | null> {
    const pool = getPool();
    const { sessionId, responseId, incidentId, websiteId } = params;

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

    const res = await pool.query<SessionDiversionRow>(query, [
      responseId,
      sessionId,
      websiteId,
    ]);

    // Also update sessions table
    try {
      await pool.query(
        `UPDATE sessions SET is_diverted = FALSE WHERE id = $1::uuid`,
        [sessionId]
      );
    } catch {
      // non-fatal
    }

    this.activeDivertedSessions.delete(sessionId);
    logger.info(`[DIVERSION-REPO] Released session ${sessionId} from honeypot diversion (responseId: ${responseId})`);
    return res.rows[0] || null;
  }
}

export const diversionRepository = new DiversionRepository();
