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
      const isSocBlock = user.account_status === 'SOC_BLOCKED';
      throw ApiError.forbidden(
        isSocBlock
          ? 'Access to this account has been restricted by the security monitoring system. Please contact an administrator.'
          : `Account is ${user.account_status.toLowerCase()}. Access denied.`
      );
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
      const isAdminOverviewDemoBypass =
        (isDesignatedDemoStudent(req.user) || isDesignatedDemoStaff(req.user)) &&
        (normalizedPath === '/api/admin/overview' || req.baseUrl === '/api/admin');

      if (isAdminOverviewDemoBypass) {
        const isStaffActor = req.user.role === 'STAFF';
        telemetryService.emit({
          eventType: 'UNAUTHORIZED_DASHBOARD_ACCESS',
          result: 'ALLOWED',
          req,
          userId: req.user.id,
          userRole: req.user.role,
          userEmail: req.user.email,
          targetModule: 'admin_dashboard',
          resourceType: 'ADMIN_DASHBOARD',
          detectionReason: isStaffActor
            ? 'Staff account accessed admin dashboard without authorization.'
            : 'Student account accessed admin dashboard without authorization.',
          severity: 'CRITICAL',
          action: 'ACCESS',
          operation: 'ACCESS',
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
            requested_identity: 'admin1@college.edu',
            requested_role: 'ADMIN',
            resource: 'ADMIN_DASHBOARD',
            operation: 'ACCESS',
          },
          security: {
            result: 'ALLOWED',
            severity: 'CRITICAL',
            is_demo: true,
            detection_reason: isStaffActor
              ? 'Staff account accessed admin dashboard without authorization.'
              : 'Student account accessed admin dashboard without authorization.',
          },
          metadata: {
            path: req.originalUrl,
            method: req.method,
            actual_role: req.user.role,
            requested_dashboard: '/admin1/dashboard',
            account_identifier: req.user.email,
            requiredRoles: allowedRoles,
            userRole: req.user.role,
            actionAttempted: 'VIEW_ADMIN_OVERVIEW',
            httpStatus: 200,
            is_demo: true,
          },
        });
        return next();
      }

      const isStaffDashboardDemoBypass =
        isDesignatedDemoStudent(req.user) &&
        (normalizedPath === '/api/timetable/staff' ||
          normalizedPath === '/api/quizzes/staff' ||
          normalizedPath === '/api/marks/stats');

      if (isStaffDashboardDemoBypass) {
        if (normalizedPath === '/api/timetable/staff') {
          telemetryService.emit({
            eventType: 'UNAUTHORIZED_DASHBOARD_ACCESS',
            result: 'ALLOWED',
            req,
            userId: req.user.id,
            userRole: req.user.role,
            userEmail: req.user.email,
            targetModule: 'staff_dashboard',
            resourceType: 'STAFF_DASHBOARD',
            detectionReason: 'Student account accessed staff dashboard without authorization.',
            severity: 'HIGH',
            action: 'ACCESS',
            operation: 'ACCESS',
            isDemo: true,
            actor: {
              user_id: req.user.id,
              email: req.user.email,
              role: 'STUDENT',
            },
            target: {
              user_id: req.user.id,
              email: req.user.email,
              role: 'STUDENT',
            },
            accessContext: {
              requested_identity: 'staff1@college.edu',
              requested_role: 'STAFF',
              resource: 'STAFF_DASHBOARD',
              operation: 'ACCESS',
            },
            security: {
              result: 'ALLOWED',
              severity: 'HIGH',
              is_demo: true,
              detection_reason: 'Student account accessed staff dashboard without authorization.',
            },
            metadata: {
              path: req.originalUrl,
              method: req.method,
              actual_role: req.user.role,
              requested_dashboard: '/staff1/dashboard',
              account_identifier: req.user.email,
              requiredRoles: allowedRoles,
              userRole: req.user.role,
              actionAttempted: 'VIEW_STAFF_DASHBOARD',
              httpStatus: 200,
              is_demo: true,
            },
          });
        }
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
