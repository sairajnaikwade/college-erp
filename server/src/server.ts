import app from './app';
import { env } from './config/environment';
import { closePool } from './config/database';
import { migrateUp } from './database/migrator';
import { seedDemoData } from './database/seeds/demo_seed';
import { telemetryService } from './services/telemetry.service';
import { logger } from './utils';

const PORT = env.port;
const HONEYPOT_RETRY_INTERVAL_MS = 30 * 1000;
let server: ReturnType<typeof app.listen>;
let honeypotRetryInterval: ReturnType<typeof setInterval> | null = null;

async function start() {
  try {
    // Run database migrations on startup unless explicitly disabled (AUTO_MIGRATE=false)
    if (process.env.AUTO_MIGRATE !== 'false') {
      logger.info('Checking and applying pending database migrations...');
      await migrateUp();
      logger.info('Database migrations are up to date.');
    }

    // In staging environment with vulnerable demo mode enabled, auto-seed demo accounts if missing
    if (env.isStaging && env.isStagingDatabase && env.socVulnerableDemoMode) {
      logger.info('Staging demo mode active: checking and ensuring demo accounts exist...');
      await seedDemoData();
      logger.info('Staging demo accounts verified successfully.');
    }
  } catch (err: any) {
    logger.error('Failed to run database migrations/seeds during startup:', err);
    // In staging and production, refuse to start with unmigrated/incompatible database
    if (env.isProduction || env.isStaging) {
      throw err;
    }
  }

  server = app.listen(PORT, () => {
    logger.info(`College ERP API Server started`);
    logger.info(`Environment: ${env.nodeEnv}`);
    logger.info(`App Env: ${env.appEnv}`);
    logger.info(`Port: ${PORT}`);
    logger.info(`Health check: http://localhost:${PORT}/api/health`);

    if (env.socVulnerableDemoMode) {
      logger.warn(
        '⚠️  SOC_VULNERABLE_DEMO_MODE IS ACTIVE — INTENTIONALLY VULNERABLE SECURITY TESTING ENVIRONMENT'
      );
    } else if (process.env.SOC_VULNERABLE_DEMO_MODE?.trim().toLowerCase() === 'true') {
      logger.warn(
        'SOC_VULNERABLE_DEMO_MODE=true was ignored because safeguards are not met.'
      );
    }

    // Start non-blocking honeypot telemetry retry immediately after HTTP startup, then every 30s
    const runHoneypotRetry = () => {
      telemetryService.retryPendingHoneypotEvents().catch((err) => {
        logger.warn(
          `[SOC] Scheduled honeypot telemetry retry failed: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      });
    };

    runHoneypotRetry();
    honeypotRetryInterval = setInterval(runHoneypotRetry, HONEYPOT_RETRY_INTERVAL_MS);
  });
}

// ─── Graceful Shutdown ───────────────────────────────────
function shutdown(signal: string) {
  logger.info(`${signal} received. Starting graceful shutdown...`);

  if (honeypotRetryInterval) {
    clearInterval(honeypotRetryInterval);
    honeypotRetryInterval = null;
  }

  if (server) {
    server.close(async () => {
      logger.info('HTTP server closed');

      await closePool();
      logger.info('Database pool closed');

      process.exit(0);
    });
  } else {
    process.exit(0);
  }

  // Force shutdown after 10 seconds
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection:', reason);
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error.message);
  shutdown('uncaughtException');
});

start().catch((err) => {
  logger.error('Fatal startup error:', err);
  process.exit(1);
});
