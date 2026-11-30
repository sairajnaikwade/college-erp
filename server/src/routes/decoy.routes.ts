import { Router } from 'express';
import { decoyController } from '../controllers/decoy.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

// Protect decoy routes with authentication (allows diverted sessions)
router.use(authenticate);

// Session diversion status check
router.get('/session-status', (req, res, next) =>
  decoyController.getSessionStatus(req, res, next)
);

// Decoy module endpoints
router.get('/students', (req, res) => decoyController.getStudents(req, res));
router.get('/students/:id', (req, res) => decoyController.getStudentById(req, res));

router.get('/attendance', (req, res) => decoyController.getAttendance(req, res));
router.post('/attendance/:id', (req, res) => decoyController.updateAttendance(req, res));

router.get('/marks', (req, res) => decoyController.getMarks(req, res));
router.post('/marks/:id', (req, res) => decoyController.updateMarks(req, res));

router.get('/fees', (req, res) => decoyController.getFees(req, res));
router.post('/fees/:id', (req, res) => decoyController.updateFeeStatus(req, res));

router.get('/documents', (req, res) => decoyController.getDocuments(req, res));
router.get('/documents/:id/download', (req, res) => decoyController.downloadDocument(req, res));

router.get('/reports', (req, res) => decoyController.getReports(req, res));

router.post('/telemetry', (req, res) => decoyController.recordTelemetry(req, res));

export default router;
