import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/environment';
import { errorHandler, defaultRateLimiter, stagingAccessGuard } from './middleware';
import { healthCheck } from './controllers/health.controller';
import routes from './routes';
import { ApiError } from './utils';

const app = express();

// ─── Proxy Configuration (Render / Reverse Proxy Client IP) ─
app.set('trust proxy', 1);

// ─── Security Headers ────────────────────────────────────
app.use(helmet());

// ─── CORS ────────────────────────────────────────────────
const allowedOrigins = env.clientUrl.includes(',')
  ? env.clientUrl.split(',').map((url) => url.trim().replace(/\/$/, ''))
  : env.clientUrl.trim().replace(/\/$/, '');

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Staging-Access-Key',
    'X-Staging-Secret',
    'x-staging-access-key',
    'x-staging-secret',
    'Cf-Access-Jwt-Assertion',
    'Cf-Access-Authenticated-User-Email',
    'X-SOC-Timestamp',
    'X-SOC-Signature',
    'x-soc-timestamp',
    'x-soc-signature',
  ],
  exposedHeaders: ['Content-Range', 'X-Content-Range', 'X-Staging-Access-Key'],
}));

// ─── Request Logging ─────────────────────────────────────
app.use(morgan(env.isDevelopment ? 'dev' : 'combined'));

// ─── Raw Body Capture (required for SOC response HMAC verification) ─
// Must be registered BEFORE express.json() so chunks are still available.
app.use('/api/soc/response', (req, _res, next) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    (req as unknown as Record<string, unknown>).rawBody = Buffer.concat(chunks);
    next();
  });
  req.on('error', next);
});

// ─── Body Parsing ────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ─── Health Probes (Unthrottled & Unauthenticated for Render) ─
app.get('/health', healthCheck);
app.get('/api/health', healthCheck);
app.get('/healthz', healthCheck);

// ─── Rate Limiting ───────────────────────────────────────
app.use('/api/', defaultRateLimiter);

// ─── Staging Access Guard (Fails closed if unauthorized) ──
app.use('/api', stagingAccessGuard);

// ─── API Routes ──────────────────────────────────────────
app.use('/api', routes);

// ─── 404 Handler ─────────────────────────────────────────
app.use((_req, _res, next) => {
  next(ApiError.notFound('Route not found'));
});

// ─── Centralized Error Handler ───────────────────────────
app.use(errorHandler);

export default app;
