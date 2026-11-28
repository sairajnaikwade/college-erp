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

export interface EmitEventParams {
  eventType: SecurityEventType;
  result: EventResult;
  req?: Request;
  userId?: string;
  userRole?: UserRole;
  targetModule?: string;
  resourceType?: ResourceType;
  resourceId?: string;
  originalValue?: unknown;
  modifiedValue?: unknown;
  detectionReason?: string;
  isDemo?: boolean;
  metadata?: Record<string, unknown>;
}

/**
 * Telemetry Service — captures and structures security events for SOC CoPilot consumption.
 */
class TelemetryService {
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
      targetModule,
      resourceType,
      resourceId,
      originalValue,
      modifiedValue,
      detectionReason,
      isDemo,
      metadata = {},
    } = params;

    const sourceIp = extractClientIp(req);
    const userAgent = req ? req.headers['user-agent'] || 'unknown' : 'internal';
    const endpoint = req ? req.originalUrl || req.url : '/';
    const method = req ? req.method : 'INTERNAL';

    const event: SecurityEvent = {
      event_id: uuidv4(),
      user_id: userId,
      role: userRole,
      event_type: eventType,
      target_module: targetModule,
      resource_type: resourceType,
      resource_id: resourceId,
      endpoint,
      method,
      result,
      ...(originalValue !== undefined ? { original_value: originalValue } : {}),
      ...(modifiedValue !== undefined ? { modified_value: modifiedValue } : {}),
      ip_address: sourceIp,
      user_agent: userAgent,
      timestamp: new Date().toISOString(),
      detection_reason: detectionReason,
      is_demo: isDemo,
      metadata,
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
    if (
      [
        'LOGIN_SUCCESS',
        'LOGIN_FAILURE',
        'LOGOUT',
        'UNAUTHORIZED_ACCESS_ATTEMPT',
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
}

export const telemetryService = new TelemetryService();
