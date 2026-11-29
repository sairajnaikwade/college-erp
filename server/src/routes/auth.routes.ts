import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';
import { env } from '../config/environment';
import { getPool } from '../config/database';
import { seedDemoData } from '../database/seeds/demo_seed';
import { telemetryService } from '../services/telemetry.service';
import { ApiError } from '../utils';
import type { AuthenticatedRequest } from '../types/common';

const router = Router();

// Public routes
router.post('/login', (req, res, next) => authController.login(req, res, next));

// Staging & Demo Diagnostics (only available when staging/demo safeguards are active)
router.get('/demo-status', async (_req, res, next) => {
  if (!env.isStaging && !env.isDevelopment) {
    return next(ApiError.forbidden('Forbidden in production'));
  }
  try {
    const pool = getPool();
    const result = await pool.query(
      `SELECT email, role, account_status, created_at 
       FROM users 
       WHERE email IN ('student1@college.edu', 'staff1@college.edu', 'admin1@college.edu')
       ORDER BY role ASC`
    );
    res.json({
      success: true,
      data: {
        demoUsers: result.rows,
        count: result.rows.length,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/seed-demo', async (_req, res, next) => {
  if (!env.isStaging || !env.isStagingDatabase || !env.socVulnerableDemoMode) {
    return next(ApiError.forbidden('Demo seeding is only available in validated staging environments with demo mode enabled.'));
  }
  try {
    await seedDemoData();
    res.json({
      success: true,
      message: 'Staging demo accounts successfully seeded/verified.',
      data: {
        accounts: ['student1@college.edu', 'staff1@college.edu', 'admin1@college.edu'],
      },
    });
  } catch (err) {
    next(err);
  }
});

// Explicit Demo Dashboard Access Telemetry Hook (only in demo mode)
router.post('/demo-dashboard-access', authenticate, async (req: AuthenticatedRequest, res, next) => {
  if (!env.socVulnerableDemoMode) {
    return next(ApiError.forbidden('Forbidden in production'));
  }
  try {
    const { requestedDashboard, requestedRole, requestedIdentity } = req.body;
    const isStaff = requestedRole === 'STAFF';
    telemetryService.emit({
      eventType: 'UNAUTHORIZED_DASHBOARD_ACCESS',
      result: 'ALLOWED',
      req,
      userId: req.user!.id,
      userRole: req.user!.role,
      userEmail: req.user!.email,
      targetModule: isStaff ? 'staff_dashboard' : 'admin_dashboard',
      resourceType: isStaff ? 'STAFF_DASHBOARD' : 'ADMIN_DASHBOARD',
      detectionReason: isStaff
        ? 'Student account accessed staff dashboard without authorization.'
        : 'Student account accessed admin dashboard without authorization.',
      severity: isStaff ? 'HIGH' : 'CRITICAL',
      action: 'ACCESS',
      operation: 'ACCESS',
      isDemo: true,
      actor: {
        user_id: req.user!.id,
        email: req.user!.email,
        role: req.user!.role,
      },
      target: {
        user_id: req.user!.id,
        email: req.user!.email,
        role: req.user!.role,
      },
      accessContext: {
        requested_identity: requestedIdentity || (isStaff ? 'staff1@college.edu' : 'admin1@college.edu'),
        requested_role: requestedRole || (isStaff ? 'STAFF' : 'ADMIN'),
        resource: isStaff ? 'STAFF_DASHBOARD' : 'ADMIN_DASHBOARD',
        operation: 'ACCESS',
      },
      security: {
        result: 'ALLOWED',
        severity: isStaff ? 'HIGH' : 'CRITICAL',
        is_demo: true,
        detection_reason: isStaff
          ? 'Student account accessed staff dashboard without authorization.'
          : 'Student account accessed admin dashboard without authorization.',
      },
      metadata: {
        path: req.originalUrl,
        method: req.method,
        actual_role: req.user!.role,
        requested_dashboard: requestedDashboard || (isStaff ? '/staff1/dashboard' : '/admin1/dashboard'),
        account_identifier: req.user!.email,
        userRole: req.user!.role,
        actionAttempted: isStaff ? 'VIEW_STAFF_DASHBOARD' : 'VIEW_ADMIN_DASHBOARD',
        httpStatus: 200,
        is_demo: true,
      },
    });
    res.json({ success: true, message: 'Telemetry recorded' });
  } catch (err) {
    next(err);
  }
});

// Protected routes
router.post('/logout', authenticate, (req, res, next) =>
  authController.logout(req, res, next)
);

router.get('/me', authenticate, (req, res, next) =>
  authController.getMe(req, res, next)
);

router.patch('/role', authenticate, (req, res, next) =>
  authController.attemptRoleChange(req, res, next)
);

export default router;
