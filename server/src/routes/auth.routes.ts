import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';
import { env } from '../config/environment';
import { getPool } from '../config/database';
import { seedDemoData } from '../database/seeds/demo_seed';
import { ApiError } from '../utils';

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
