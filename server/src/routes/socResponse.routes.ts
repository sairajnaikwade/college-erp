import { Router } from 'express';
import { socResponseController } from '../controllers/socResponse.controller';
import { verifySocResponseSignature } from '../middleware/soc-response-auth';

const router = Router();

// Dedicated server-to-server SOC CoPilot response endpoints.
// Requires valid X-SOC-Timestamp and HMAC-SHA256 signature using SOC_RESPONSE_SECRET.
router.use(verifySocResponseSignature);

router.post('/block-user', (req, res, next) =>
  socResponseController.blockUser(req, res, next)
);

router.post('/unblock-user', (req, res, next) =>
  socResponseController.unblockUser(req, res, next)
);

export default router;
