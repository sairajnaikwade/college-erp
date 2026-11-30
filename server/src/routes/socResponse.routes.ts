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

// Honeypot exact-session diversion
// Primary SOC endpoint: /divert-honeypot (compatible aliases: /divert-session, /divert)
router.post('/divert-honeypot', (req, res, next) =>
  socResponseController.divertSession(req, res, next)
);
router.post('/divert-session', (req, res, next) =>
  socResponseController.divertSession(req, res, next)
);
router.post('/divert', (req, res, next) =>
  socResponseController.divertSession(req, res, next)
);

// Honeypot analyst session release
// Primary SOC endpoint: /release-honeypot (compatible aliases: /release-session, /release)
router.post('/release-honeypot', (req, res, next) =>
  socResponseController.releaseSession(req, res, next)
);
router.post('/release-session', (req, res, next) =>
  socResponseController.releaseSession(req, res, next)
);
router.post('/release', (req, res, next) =>
  socResponseController.releaseSession(req, res, next)
);

export default router;
