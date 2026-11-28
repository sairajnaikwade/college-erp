import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

// Public routes
router.post('/login', (req, res, next) => authController.login(req, res, next));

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
