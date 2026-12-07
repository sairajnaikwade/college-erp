import { Response, NextFunction } from 'express';
import { ApiError } from '../utils/api-error';
import { verifyToken } from '../utils/token';
import { userRepository } from '../repositories/user.repository';
import { sessionRepository } from '../repositories/session.repository';
import { ipBlocklistRepository } from '../repositories/ip-blocklist.repository';
import { diversionRepository } from '../repositories/diversion.repository';
import { telemetryService } from '../services/telemetry.service';
import { extractClientIp } from '../utils/client-ip';
import { env } from '../config/environment';
import {
  AuthenticatedRequest,
} from '../types/common';
import { UserRole } from '../types/security-events';

/**
 * Authentication middleware — verifies JWT, IP blocklist, and session validity.
 */
export async function authenticate(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. IP Blocklist Enforcement Gate
    const clientIp = extractClientIp(req);
    const websiteId = env.socCopilotWebsiteId || 'WEB-001';
    const activeBlock = await ipBlocklistRepository.findActiveBlock(clientIp, websiteId);

    if (activeBlock) {
      telemetryService.emit({
        eventType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        result: 'DENIED',
        req,
        metadata: {
          reason: 'IP_BLOCKED',
          blockedIp: clientIp,
          blockReason: activeBlock.reason,
          expiresAt: activeBlock.expires_at,
          sourceIncidentId: activeBlock.source_incident_id,
        },
      });
      throw ApiError.forbidden(
        'Access is temporarily restricted due to security policy.'
      );
    }

    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Authentication token missing or invalid format.');
    }

    const token = authHeader.substring(7).trim();
    const payload = verifyToken(token);

    if (!payload) {
      throw ApiError.unauthorized('Session has expired or token is invalid.');
    }

    const user = await userRepository.findById(payload.userId);
    if (!user) {
      throw ApiError.unauthorized('User associated with this token no longer exists.');
    }

    if (user.account_status !== 'ACTIVE') {
      telemetryService.emit({
        eventType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        result: 'DENIED',
        req,
        userId: user.id,
        userRole: user.role,
        resourceType: 'USER',
        resourceId: user.id,
        metadata: {
          reason: 'INACTIVE_ACCOUNT_ACCESS_ATTEMPT',
          accountStatus: user.account_status,
        },
      });
      const isSocBlock = user.account_status === 'SOC_BLOCKED';
      throw ApiError.forbidden(
        isSocBlock
          ? 'ACCOUNT_BLOCKED: Access to this account has been restricted by the security monitoring system. Please contact an administrator.'
          : `ACCOUNT_BLOCKED: Account is ${user.account_status.toLowerCase()}. Access denied.`
      );
    }

    // Verify session has not been revoked in active sessions registry
    if (payload.sessionId) {
      const sessionRow = await sessionRepository.findSessionById(payload.sessionId);
      if (sessionRow && (sessionRow.revoked_at || (sessionRow.expires_at && new Date(sessionRow.expires_at) < new Date()))) {
        throw ApiError.unauthorized('Session has been revoked or expired. Please log in again.');
      }
    }

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      accountStatus: user.account_status,
      firstName: user.first_name,
      lastName: user.last_name,
      departmentId: user.department_id || undefined,
      sessionId: payload.sessionId,
    };
    req.sessionId = payload.sessionId;

    // ─── Exact-Session Honeypot Diversion Enforcement ─────────
    if (payload.sessionId) {
      const isDiverted = await diversionRepository.isSessionDiverted(payload.sessionId);
      if (isDiverted) {
        req.isDiverted = true;
        if (req.user) req.user.isDiverted = true;

        const reqPath = req.originalUrl || req.url || '';
        const isDecoyAllowed =
          reqPath.startsWith('/api/decoy') ||
          reqPath.startsWith('/decoy') ||
          reqPath === '/api/auth/me' ||
          reqPath === '/api/auth/logout';

        if (!isDecoyAllowed) {
          // Block access to real ERP APIs and signal frontend redirection
          _res.status(403).json({
            success: false,
            diverted: true,
            redirectTo: '/decoy/portal',
            message: 'Access restricted: Session diverted to institutional honeypot portal.',
            timestamp: new Date().toISOString(),
          });
          return;
        }
      }
    }

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Returns true only when isolated development demo mode is active and the
 * authenticated user is one of the designated demo Student accounts.
 */
export function isDesignatedDemoStudent(user?: AuthenticatedRequest['user']): boolean {
  if (!env.socVulnerableDemoMode || !user || user.role !== 'STUDENT') {
    return false;
  }
  const email = user.email?.trim().toLowerCase();
  const username = user.username?.trim().toLowerCase();
  return (
    email === 'demo.student@college.edu' ||
    username === 'demo.student' ||
    email === 'student1@college.edu' ||
    username === 'student1'
  );
}

/**
 * Returns true only when isolated development demo mode is active and the
 * authenticated user is the designated demo Staff account.
 */
export function isDesignatedDemoStaff(user?: AuthenticatedRequest['user']): boolean {
  if (!env.socVulnerableDemoMode || !user || user.role !== 'STAFF') {
    return false;
  }
  const email = user.email?.trim().toLowerCase();
  const username = user.username?.trim().toLowerCase();
  return email === 'staff1@college.edu' || username === 'staff1';
}

/**
 * Authorization middleware factory — Role-Based Access Control (RBAC).
 */
export function authorize(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required.'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      const normalizedPath = req.originalUrl.split('?')[0];

      // Vulnerable Demo Mode: Allow student1 (and staff1 for admin) to access all sections
      // while generating security logs and telemetry to SOC CoPilot
      if (
        (isDesignatedDemoStudent(req.user) || isDesignatedDemoStaff(req.user)) &&
        env.socVulnerableDemoMode
      ) {
        const isStaffActor = req.user.role === 'STAFF';
        const targetRole = allowedRoles.includes('ADMIN') ? 'ADMIN' : 'STAFF';
        const targetModule = req.baseUrl?.replace(/^\/api\//, '') || req.originalUrl.split('/')[2] || 'unknown';
        const isHighOrCritical = targetRole === 'ADMIN' ? 'CRITICAL' : 'HIGH';
        const eventType = targetRole === 'ADMIN' 
          ? (isStaffActor ? 'STAFF_ACCESS_ADMIN_DASHBOARD' : 'STUDENT_ACCESS_ADMIN_DASHBOARD')
          : 'STUDENT_ACCESS_STAFF_DASHBOARD';

        telemetryService.emit({
          eventType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
          result: 'ALLOWED',
          req,
          userId: req.user.id,
          userRole: req.user.role,
          userEmail: req.user.email,
          targetModule,
          resourceType: targetRole === 'ADMIN' ? 'ADMIN_DASHBOARD' : 'STAFF_DASHBOARD',
          detectionReason: `${req.user.role} account accessed ${targetRole} resource (${targetModule}) without authorization in vulnerable demo mode.`,
          severity: isHighOrCritical,
          action: req.method,
          operation: req.method,
          isDemo: true,
          actor: {
            user_id: req.user.id,
            email: req.user.email,
            role: req.user.role,
          },
          target: {
            user_id: req.user.id,
            email: req.user.email,
            role: req.user.role,
          },
          accessContext: {
            requested_identity: targetRole === 'ADMIN' ? 'admin1@college.edu' : 'staff1@college.edu',
            requested_role: targetRole,
            resource: targetModule.toUpperCase(),
            operation: req.method,
          },
          security: {
            result: 'ALLOWED',
            severity: isHighOrCritical,
            is_demo: true,
            detection_reason: `${req.user.role} account accessed ${targetRole} resource (${targetModule}) without authorization.`,
          },
          metadata: {
            path: req.originalUrl,
            method: req.method,
            actual_role: req.user.role,
            account_identifier: req.user.email,
            requiredRoles: allowedRoles,
            userRole: req.user.role,
            actionAttempted: `ACCESS_${targetRole}_${targetModule.toUpperCase()}`,
            httpStatus: 200,
            is_demo: true,
          },
        });

        return next();
      }

      telemetryService.emit({
        eventType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        result: 'DENIED',
        req,
        userId: req.user.id,
        userRole: req.user.role,
        targetModule: req.baseUrl?.replace(/^\/api\//, '') || 'unknown',
        resourceType: 'USER',
        detectionReason: 'RBAC_INSUFFICIENT_ROLE',
        metadata: {
          path: req.originalUrl,
          method: req.method,
          requiredRoles: allowedRoles,
          userRole: req.user.role,
          httpStatus: 403,
        },
      });

      return next(
        ApiError.forbidden(
          `Forbidden: Role '${req.user.role}' is not authorized to access this resource.`
        )
      );
    }

    next();
  };
}
