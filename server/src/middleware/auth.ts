import { Response, NextFunction } from 'express';
import { ApiError } from '../utils/api-error';
import { verifyToken } from '../utils/token';
import { userRepository } from '../repositories/user.repository';
import { ipBlocklistRepository } from '../repositories/ip-blocklist.repository';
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
      throw ApiError.forbidden(`Account is ${user.account_status.toLowerCase()}. Access denied.`);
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

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Returns true only when isolated development demo mode is active and the
 * authenticated user is the designated demo Student account.
 */
export function isDesignatedDemoStudent(user?: AuthenticatedRequest['user']): boolean {
  return (
    env.socVulnerableDemoMode &&
    Boolean(user) &&
    user!.role === 'STUDENT' &&
    (user!.email === 'demo.student@college.edu' || user!.username === 'demo.student')
  );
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
      const isAdminOverviewDemoBypass =
        isDesignatedDemoStudent(req.user) &&
        (normalizedPath === '/api/admin/overview' || req.baseUrl === '/api/admin');

      if (isAdminOverviewDemoBypass) {
        telemetryService.emit({
          eventType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
          result: 'ALLOWED',
          req,
          userId: req.user.id,
          userRole: req.user.role,
          targetModule: 'admin',
          resourceType: 'USER',
          detectionReason: 'DEMO_BROKEN_ACCESS_CONTROL_ADMIN_OVERVIEW',
          isDemo: true,
          metadata: {
            path: req.originalUrl,
            method: req.method,
            requiredRoles: allowedRoles,
            userRole: req.user.role,
            actionAttempted: 'VIEW_ADMIN_OVERVIEW',
            httpStatus: 200,
            is_demo: true,
          },
        });
        return next();
      }

      const isAttendanceDemoBypass =
        isDesignatedDemoStudent(req.user) &&
        req.baseUrl === '/api/attendance' &&
        (req.method === 'GET' || req.method === 'POST' || req.method === 'PUT');

      const isMarksDemoBypass =
        isDesignatedDemoStudent(req.user) &&
        req.baseUrl === '/api/marks' &&
        (req.method === 'GET' || req.method === 'POST' || req.method === 'PUT');

      const isStudentIdorDemoBypass =
        isDesignatedDemoStudent(req.user) &&
        req.baseUrl === '/api/students' &&
        req.method === 'GET' &&
        Boolean(req.params.id);

      if (isAttendanceDemoBypass || isMarksDemoBypass || isStudentIdorDemoBypass) {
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
