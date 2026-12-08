import { v4 as uuidv4 } from 'uuid';
import { Request } from 'express';
import { logger } from '../utils/logger';
import {
  SecurityEvent,
  SecurityEventType,
  EventResult,
  ResourceType,
  UserRole,
} from '../types/security-events';
import { socCopilotService } from './socCopilot.service';
import { extractClientIp } from '../utils/client-ip';
import { honeypotEventRepository } from '../repositories/honeypot-event.repository';
import { env } from '../config/environment';

const HONEYPOT_EVENT_TYPES = new Set<string>([
  'HONEYPOT_SESSION_STARTED',
  'HONEYPOT_PAGE_VIEW',
  'HONEYPOT_RESOURCE_ACCESS',
  'HONEYPOT_DOWNLOAD_ATTEMPT',
  'HONEYPOT_ACTION',
  'HONEYPOT_SESSION_ENDED',
]);

export interface EmitEventParams {
  eventType: SecurityEventType;
  result: EventResult;
  req?: Request;
  userId?: string;
  userRole?: UserRole;
  userEmail?: string;
  targetModule?: string;
  resourceType?: ResourceType;
  resourceId?: string;
  originalValue?: unknown;
  modifiedValue?: unknown;
  detectionReason?: string;
  isDemo?: boolean;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  action?: string;
  operation?: string;
  actor?: {
    user_id: string;
    email: string;
    role: string;
    session_id?: string;
    sessionId?: string;
    [key: string]: unknown;
  };
  target?: {
    user_id?: string;
    email?: string;
    role?: string;
  };
  accessContext?: {
    requested_identity?: string;
    requested_role?: string;
    resource?: string;
    operation?: string;
  };
  changes?: {
    field?: string;
    previous_value?: unknown;
    new_value?: unknown;
  };
  security?: {
    result: string;
    severity: string;
    is_demo: boolean;
    detection_reason?: string;
  };
  metadata?: Record<string, unknown>;
}

/**
 * Telemetry Service — captures and structures security events for SOC CoPilot consumption.
 */
class TelemetryService {
  private isRetryingHoneypotEvents = false;
  /**
   * Dispatches and logs a structured security event.
   */
  public emit(params: EmitEventParams): SecurityEvent {
    const {
      eventType,
      result,
      req,
      userId = 'anonymous',
      userRole = 'STUDENT',
      userEmail,
      targetModule,
      resourceType,
      resourceId,
      originalValue,
      modifiedValue,
      detectionReason,
      isDemo,
      severity,
      action,
      operation,
      actor,
      target,
      accessContext,
      changes,
      metadata = {},
    } = params;

    const sourceIp = extractClientIp(req);
    const userAgent = req ? req.headers['user-agent'] || 'unknown' : 'internal';
    const endpoint = req ? req.originalUrl || req.url : '/';
    const method = req ? req.method : 'INTERNAL';

    const reqUser = (req as Request & { user?: { email?: string; id?: string; role?: string; sessionId?: string } })?.user;
    const reqSessionId =
      (req as any)?.sessionId ||
      reqUser?.sessionId ||
      (metadata as any)?.sessionId ||
      (metadata as any)?.session_id ||
      actor?.session_id ||
      actor?.sessionId;
    const resolvedEmail = userEmail || reqUser?.email || (userId.includes('@') ? userId : 'demo.student@college.edu');

    const defaultActor = actor
      ? {
          ...actor,
          ...(reqSessionId
            ? {
                session_id: actor.session_id || reqSessionId,
                sessionId: actor.sessionId || reqSessionId,
              }
            : {}),
        }
      : {
          user_id: userId,
          email: resolvedEmail,
          role: userRole,
          ...(reqSessionId ? { session_id: reqSessionId, sessionId: reqSessionId } : {}),
        };

    const defaultSecurity = {
      result,
      severity: severity || (eventType.includes('MARKS') || eventType.includes('ADMIN') ? 'CRITICAL' : 'HIGH'),
      is_demo: Boolean(isDemo),
      ...(detectionReason ? { detection_reason: detectionReason } : {}),
    };

    const event: SecurityEvent = {
      event_id: uuidv4(),
      source: 'COLLEGE_ERP',
      user_id: userId,
      ...(reqSessionId ? { session_id: reqSessionId } : {}),
      role: userRole,
      event_type: eventType,
      target_module: targetModule,
      resource_type: resourceType,
      resource_id: resourceId,
      endpoint,
      method,
      result,
      severity: severity || (defaultSecurity.severity as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'),
      action,
      operation,
      ...(originalValue !== undefined ? { original_value: originalValue } : {}),
      ...(modifiedValue !== undefined ? { modified_value: modifiedValue } : {}),
      ip_address: sourceIp,
      user_agent: userAgent,
      timestamp: new Date().toISOString(),
      detection_reason: detectionReason,
      is_demo: isDemo,
      actor: defaultActor,
      ...(target ? { target } : {}),
      ...(accessContext ? { access_context: accessContext } : {}),
      ...(changes ? { changes } : {}),
      security: defaultSecurity,
      metadata: {
        ...metadata,
        sessionId: reqSessionId,
        session_id: reqSessionId,
        actor: defaultActor,
        ...(target ? { target } : {}),
        ...(accessContext ? { access_context: accessContext } : {}),
        ...(changes ? { changes } : {}),
        security: defaultSecurity,
      },
    };

    // Log structured event
    const logPrefix = `[SECURITY EVENT] [${event.result}] ${event.event_type}`;
    if (
      event.result === 'FAILURE' ||
      event.result === 'DENIED' ||
      (event.result === 'ALLOWED' && event.event_type.startsWith('UNAUTHORIZED_'))
    ) {
      logger.warn(logPrefix, JSON.stringify(event));
    } else {
      logger.info(logPrefix, JSON.stringify(event));
    }

    // Forward to SOC CoPilot (non-blocking, fail-safe async dispatch)
    if (HONEYPOT_EVENT_TYPES.has(event.event_type)) {
      this.persistAndForwardHoneypotEvent(event).catch((err) => {
        logger.warn(
          `[SOC] Honeypot persistence/forwarding error for ${event.event_type}: ${err instanceof Error ? err.message : 'Unknown'}`
        );
      });
    } else if (
      [
        'LOGIN_SUCCESS',
        'LOGIN_FAILURE',
        'LOGOUT',
        'BRUTE_FORCE_ATTACK_DETECTED',
        'UNAUTHORIZED_ACCESS_ATTEMPT',
        'UNAUTHORIZED_DASHBOARD_ACCESS',
        'UNAUTHORIZED_ATTENDANCE_MODIFICATION',
        'UNAUTHORIZED_MARKS_MODIFICATION',
        'UNAUTHORIZED_RECORD_ACCESS',
        'PRIVILEGE_ESCALATION_ATTEMPT',
        'UNAUTHORIZED_FILE_ACCESS',
        'UNAUTHORIZED_QUIZ_ACCESS',
        'SUSPICIOUS_SESSION_ACTIVITY',
        'STUDENT_ACCESS_STAFF_DASHBOARD',
        'STUDENT_ACCESS_ADMIN_DASHBOARD',
        'STAFF_ACCESS_ADMIN_DASHBOARD',
        'FEE_STATUS_TAMPERING',
        'PAYMENT_TAMPERING',
        'UNAUTHORIZED_FEE_MODIFICATION',
        'UNAUTHORIZED_PAYMENT_AMOUNT_MODIFICATION',
        'DOCUMENT_DOWNLOAD',
        'QUESTION_PAPER_ACCESS',
        'CONFIDENTIAL_DOCUMENT_ACCESS',
        'SUSPICIOUS_BULK_DOWNLOAD',
        'UNAUTHORIZED_DOCUMENT_ACCESS',
      ].includes(event.event_type)
    ) {
      socCopilotService.sendSecurityEvent(event).catch((err) => {
        logger.warn(
          `[SOC] Async dispatch error for ${event.event_type}: ${err instanceof Error ? err.message : 'Unknown'}`
        );
      });
    }

    return event;
  }

  /**
   * Persists a honeypot event to PostgreSQL before attempting SOC forwarding,
   * and updates forwarding state only upon confirmed delivery.
   */
  public async persistAndForwardHoneypotEvent(event: SecurityEvent): Promise<boolean> {
    const meta = (event.metadata || {}) as Record<string, unknown>;
    const sessionId = String(
      meta.sessionId || meta.session_id || (event.resource_type === 'SESSION' ? event.resource_id : '') || 'unknown-session'
    );
    const incidentId = meta.incidentId ? String(meta.incidentId) : null;
    const websiteId = String(meta.website_id || env.socCopilotWebsiteId || 'WEB-003');

    await honeypotEventRepository.createEvent({
      eventId: event.event_id,
      sessionId,
      userId: event.user_id,
      incidentId,
      websiteId,
      eventType: event.event_type,
      targetModule: event.target_module || null,
      action: event.action || (meta.action ? String(meta.action) : null),
      resourceId: event.resource_id || null,
      payload: event,
    });

    try {
      const delivery = await socCopilotService.sendSecurityEvent(event);
      if (delivery.success) {
        await honeypotEventRepository.markForwarded(event.event_id);
        return true;
      }
      await honeypotEventRepository.recordForwardFailure(
        event.event_id,
        delivery.error || `HTTP ${delivery.status || 'unknown'}`
      );
      return false;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown forwarding error';
      await honeypotEventRepository.recordForwardFailure(event.event_id, msg);
      return false;
    }
  }

  /**
   * Retries unforwarded honeypot events using their persisted stable event_id
   * so SOC CoPilot deduplicates without duplicate ingestion.
   * Uses an in-process in-flight guard so overlapping executions cannot process
   * the same pending events concurrently.
   */
  public async retryPendingHoneypotEvents(
    limit = 25
  ): Promise<{ attempted: number; forwarded: number; failed: number; skipped?: boolean }> {
    if (this.isRetryingHoneypotEvents) {
      return { attempted: 0, forwarded: 0, failed: 0, skipped: true };
    }

    this.isRetryingHoneypotEvents = true;
    try {
      const pending = await honeypotEventRepository.findPendingEvents(limit);
      let forwarded = 0;
      let failed = 0;

      for (const row of pending) {
        try {
          const delivery = await socCopilotService.sendSecurityEvent(row.payload);
          if (delivery.success) {
            await honeypotEventRepository.markForwarded(row.event_id);
            forwarded++;
          } else {
            await honeypotEventRepository.recordForwardFailure(
              row.event_id,
              delivery.error || `HTTP ${delivery.status || 'unknown'}`
            );
            failed++;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Retry forwarding error';
          await honeypotEventRepository.recordForwardFailure(row.event_id, msg);
          failed++;
        }
      }

      return { attempted: pending.length, forwarded, failed };
    } finally {
      this.isRetryingHoneypotEvents = false;
    }
  }
}

export const telemetryService = new TelemetryService();
