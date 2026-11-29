import { Router } from 'express';
import { feeController } from '../controllers/fee.controller';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();

// All fee routes require authentication
router.use(authenticate);

// Student can view their own fees
router.get('/my', feeController.getMyFees);

// Admin / Staff can view all fees
router.get('/', authorize('ADMIN', 'STAFF'), feeController.getAllFees);
router.get('/:id', authorize('ADMIN', 'STAFF'), feeController.getFeeById);

// Authorized Admin Update Endpoint: Strictly requires ADMIN or STAFF role
router.put('/:id', authorize('ADMIN', 'STAFF'), feeController.adminUpdateFee);

// Status modification endpoint:
// - If called by ADMIN/STAFF: succeeds and audits the official change
// - If called by STUDENT: strictly forbidden (403) and sends CRITICAL telemetry to SOC CoPilot
router.put('/:id/status', feeController.tamperPaymentStatus);
router.post('/:id/tamper-status', feeController.tamperPaymentStatus);

export default router;
