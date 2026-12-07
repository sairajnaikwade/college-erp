import { getPool } from '../config/database';
import { logger } from '../utils/logger';
import { SecurityEvent } from '../types/security-events';

export interface HoneypotEventRow {
  id: string;
  event_id: string;
  session_id: string;
  user_id: string | null;
  incident_id: string | null;
  website_id: string;
  event_type: string;
  target_module: string | null;
  action: string | null;
  resource_id: string | null;
  payload: SecurityEvent;
  soc_forwarded: boolean;
  soc_forwarded_at: Date | null;
  forward_attempts: number;
  last_forward_error: string | null;
  created_at: Date;
}

export interface CreateHoneypotEventParams {
  eventId: string;
  sessionId: string;
  userId?: string | null;
  incidentId?: string | null;
  websiteId: string;
  eventType: string;
  targetModule?: string | null;
  action?: string | null;
  resourceId?: string | null;
  payload: SecurityEvent;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class HoneypotEventRepository {
  /**
   * Persists a honeypot interaction or lifecycle event before SOC forwarding.
   * Uses event_id uniqueness for idempotency.
   */
  public async createEvent(params: CreateHoneypotEventParams): Promise<HoneypotEventRow | null> {
    const pool = getPool();
    const safeUserId =
      params.userId && UUID_REGEX.test(params.userId.trim()) ? params.userId.trim() : null;

    const query = `
      INSERT INTO honeypot_events (
        event_id,
        session_id,
        user_id,
        incident_id,
        website_id,
        event_type,
        target_module,
        action,
        resource_id,
        payload
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
      ON CONFLICT (event_id) DO NOTHING
      RETURNING *;
    `;

    try {
      const res = await pool.query<HoneypotEventRow>(query, [
        params.eventId,
        params.sessionId || 'unknown-session',
        safeUserId,
        params.incidentId || null,
        params.websiteId || 'WEB-003',
        params.eventType,
        params.targetModule || null,
        params.action || null,
        params.resourceId || null,
        JSON.stringify(params.payload),
      ]);
      return res.rows[0] || null;
    } catch (err) {
      logger.error('[HONEYPOT-EVENT-REPO] Failed to persist honeypot event:', err);
      throw err;
    }
  }

  /**
   * Marks an event as successfully forwarded to SOC CoPilot.
   */
  public async markForwarded(eventId: string): Promise<void> {
    const pool = getPool();
    await pool.query(
      `UPDATE honeypot_events
       SET soc_forwarded = TRUE,
           soc_forwarded_at = NOW(),
           forward_attempts = forward_attempts + 1,
           last_forward_error = NULL
       WHERE event_id = $1`,
      [eventId]
    );
  }

  /**
   * Records a failed forwarding attempt while leaving soc_forwarded = FALSE for retry.
   */
  public async recordForwardFailure(eventId: string, errorMessage: string): Promise<void> {
    const pool = getPool();
    await pool.query(
      `UPDATE honeypot_events
       SET soc_forwarded = FALSE,
           forward_attempts = forward_attempts + 1,
           last_forward_error = $2
       WHERE event_id = $1`,
      [eventId, errorMessage.slice(0, 1000)]
    );
  }

  /**
   * Retrieves unforwarded honeypot events for retry processing.
   */
  public async findPendingEvents(limit = 50): Promise<HoneypotEventRow[]> {
    const pool = getPool();
    const res = await pool.query<HoneypotEventRow>(
      `SELECT *
       FROM honeypot_events
       WHERE soc_forwarded = FALSE
       ORDER BY created_at ASC
       LIMIT $1`,
      [limit]
    );
    return res.rows;
  }

  /**
   * Retrieves a single persisted honeypot event by its stable event_id.
   */
  public async findByEventId(eventId: string): Promise<HoneypotEventRow | null> {
    const pool = getPool();
    const res = await pool.query<HoneypotEventRow>(
      `SELECT * FROM honeypot_events WHERE event_id = $1 LIMIT 1`,
      [eventId]
    );
    return res.rows[0] || null;
  }

  /**
   * Lists persisted honeypot events for a specific session.
   */
  public async findBySessionId(sessionId: string): Promise<HoneypotEventRow[]> {
    const pool = getPool();
    const res = await pool.query<HoneypotEventRow>(
      `SELECT *
       FROM honeypot_events
       WHERE session_id = $1
       ORDER BY created_at ASC`,
      [sessionId]
    );
    return res.rows;
  }
}

export const honeypotEventRepository = new HoneypotEventRepository();
