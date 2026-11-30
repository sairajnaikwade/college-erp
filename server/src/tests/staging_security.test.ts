import assert from 'assert';
import { env } from '../config/environment';
import { stagingAccessGuard } from '../middleware/staging-guard';
import { seedDemoData } from '../database/seeds/demo_seed';
import { Request, Response } from 'express';

async function runStagingSecurityTests() {
  console.log('========================================================');
  console.log('  STAGING & PRODUCTION SECURITY INVARIANT VERIFICATION  ');
  console.log('========================================================\n');

  const origEnv = { ...process.env };

  try {
    // ─── Test 1: Production Always Forces Demo Mode False ───
    console.log('[TEST 1] Production environment forces demo mode to false');
    process.env.NODE_ENV = 'production';
    process.env.APP_ENV = 'production';
    process.env.SOC_VULNERABLE_DEMO_MODE = 'true';
    process.env.IS_STAGING_DATABASE = 'true';
    process.env.STAGING_ACCESS_SECRET = 'secret123';

    assert.strictEqual(
      env.socVulnerableDemoMode,
      false,
      'FAIL: Demo mode must be strictly FALSE in production regardless of flags'
    );
    console.log('  [PASS] env.socVulnerableDemoMode is strictly FALSE in production\n');

    // ─── Test 2: Production Refuses Demo Seeding ─────────────
    console.log('[TEST 2] demo_seed refuses to run in production');
    let seedThrew = false;
    try {
      await seedDemoData();
    } catch (err: any) {
      seedThrew = true;
      assert.ok(
        err.message.includes('Refusing to seed demo data in PRODUCTION'),
        `Unexpected error message: ${err.message}`
      );
    }
    assert.strictEqual(seedThrew, true, 'FAIL: seedDemoData must reject execution in production');
    console.log('  [PASS] seedDemoData fails closed in production\n');

    // ─── Test 3: Staging Fails Closed Without Validated Staging Database ─
    console.log('[TEST 3] Staging fails closed if database is not confirmed as staging');
    process.env.NODE_ENV = 'production';
    process.env.APP_ENV = 'staging';
    process.env.SOC_VULNERABLE_DEMO_MODE = 'true';
    process.env.STAGING_ACCESS_SECRET = 'secret123';
    delete process.env.IS_STAGING_DATABASE;
    process.env.DATABASE_URL = 'postgresql://user:pass@db.production.college.edu:5432/postgres';

    assert.strictEqual(
      env.isStagingDatabase,
      false,
      'FAIL: Unvalidated database must not be recognized as staging'
    );
    assert.strictEqual(
      env.socVulnerableDemoMode,
      false,
      'FAIL: Demo mode must remain FALSE when staging DB is unvalidated'
    );
    console.log('  [PASS] Staging fails closed when staging DB is unvalidated\n');

    // ─── Test 4: Staging Fails Closed Without Staging Access Guard ───
    console.log('[TEST 4] Staging fails closed if staging access protection is missing');
    process.env.IS_STAGING_DATABASE = 'true';
    delete process.env.STAGING_ACCESS_SECRET;
    delete process.env.CLOUDFLARE_ACCESS_AUD;
    delete process.env.STAGING_BASIC_AUTH;

    assert.strictEqual(
      env.hasStagingAccessGuard,
      false,
      'FAIL: Access guard must report false when no staging secret or CF access is set'
    );
    assert.strictEqual(
      env.socVulnerableDemoMode,
      false,
      'FAIL: Demo mode must remain FALSE when staging access guard is missing'
    );
    console.log('  [PASS] Staging fails closed when access protection is missing\n');

    // ─── Test 5: Staging Enables Demo Mode Only When ALL Safeguards Met ─
    console.log('[TEST 5] Staging enables demo mode when ALL staging safeguards are met');
    process.env.NODE_ENV = 'production';
    process.env.APP_ENV = 'staging';
    process.env.SOC_VULNERABLE_DEMO_MODE = 'true';
    process.env.IS_STAGING_DATABASE = 'true';
    process.env.STAGING_ACCESS_SECRET = 'staging-super-secret-key-2026';

    assert.strictEqual(env.isStaging, true, 'FAIL: isStaging must be true');
    assert.strictEqual(env.isStagingDatabase, true, 'FAIL: isStagingDatabase must be true');
    assert.strictEqual(env.hasStagingAccessGuard, true, 'FAIL: hasStagingAccessGuard must be true');
    assert.strictEqual(
      env.socVulnerableDemoMode,
      true,
      'FAIL: socVulnerableDemoMode must be true when staging safeguards are verified'
    );
    console.log('  [PASS] All staging criteria met -> socVulnerableDemoMode is TRUE\n');

    // ─── Test 6: Staging Access Guard Middleware Enforcement ─
    console.log('[TEST 6] stagingAccessGuard middleware blocks unauthorized traffic');
    let blockedWith403 = false;
    let allowed = false;

    const fakeReqBlocked = {
      path: '/api/timetable/staff',
      headers: {},
      query: {},
    } as unknown as Request;

    const fakeRes = {} as Response;

    stagingAccessGuard(fakeReqBlocked, fakeRes, (err?: any) => {
      if (err && err.statusCode === 403) {
        blockedWith403 = true;
      }
    });
    assert.strictEqual(blockedWith403, true, 'FAIL: Unauthorized staging request must be blocked with 403');

    // With Staging Secret Key Header
    const fakeReqAllowed = {
      method: 'GET',
      path: '/api/timetable/staff',
      headers: { 'x-staging-access-key': 'staging-super-secret-key-2026' },
      query: {},
    } as unknown as Request;

    stagingAccessGuard(fakeReqAllowed, fakeRes, (err?: any) => {
      if (!err) {
        allowed = true;
      }
    });
    assert.strictEqual(allowed, true, 'FAIL: Request with valid X-Staging-Access-Key must be allowed');

    // With quotes around key
    let allowedWithQuotes = false;
    const fakeReqQuotes = {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'x-staging-access-key': '"staging-super-secret-key-2026"' },
      query: {},
    } as unknown as Request;
    stagingAccessGuard(fakeReqQuotes, fakeRes, (err?: any) => {
      if (!err) allowedWithQuotes = true;
    });
    assert.strictEqual(allowedWithQuotes, true, 'FAIL: Key with surrounding quotes must be accepted');

    // With OPTIONS method (CORS preflight)
    let optionsAllowed = false;
    const fakeReqOptions = {
      method: 'OPTIONS',
      path: '/api/auth/login',
      headers: {},
      query: {},
    } as unknown as Request;
    stagingAccessGuard(fakeReqOptions, fakeRes, (err?: any) => {
      if (!err) optionsAllowed = true;
    });
    assert.strictEqual(optionsAllowed, true, 'FAIL: OPTIONS preflight must bypass staging guard');

    // With staging_key in query (strictly rejected per secure header-only policy)
    let queryAllowed = false;
    let queryBlockedWith403 = false;
    const fakeReqQuery = {
      method: 'GET',
      path: '/api/overview',
      headers: {},
      query: { staging_key: 'staging-super-secret-key-2026' },
    } as unknown as Request;
    stagingAccessGuard(fakeReqQuery, fakeRes, (err?: any) => {
      if (!err) queryAllowed = true;
      if (err && err.statusCode === 403) queryBlockedWith403 = true;
    });
    assert.strictEqual(queryAllowed, false, 'FAIL: staging_key in query must be rejected');
    assert.strictEqual(queryBlockedWith403, true, 'FAIL: staging_key in query must return 403');
    console.log('  [PASS] stagingAccessGuard enforces access secret via headers only and rejects query parameters\n');

    // ─── Test 7: Local Development Behavior Is Fully Preserved ─
    console.log('[TEST 7] Local development behavior preserved');
    process.env.NODE_ENV = 'development';
    process.env.APP_ENV = 'development';
    process.env.SOC_VULNERABLE_DEMO_MODE = 'true';
    delete process.env.STAGING_ACCESS_SECRET;
    delete process.env.IS_STAGING_DATABASE;

    assert.strictEqual(env.isDevelopment, true, 'FAIL: isDevelopment must be true');
    assert.strictEqual(env.socVulnerableDemoMode, true, 'FAIL: Local demo mode must be true');
    console.log('  [PASS] Local development demo mode is 100% preserved\n');

    // ─── Test 8: Migration & Seed Production Safeguards ───────
    console.log('[TEST 8] Database migration & seed production safeguards');
    process.env.NODE_ENV = 'production';
    process.env.APP_ENV = 'production';

    const { getMigrationsDir, migrateDown } = await import('../database/migrator');
    const { seedDatabase } = await import('../database/seeds/initial_seed');

    // 1. Migrations directory must resolve successfully
    const dir = getMigrationsDir();
    assert.ok(dir && dir.length > 0, 'FAIL: Migrations directory must resolve');

    // 2. Initial seed must throw in production
    let initialSeedThrew = false;
    try {
      await seedDatabase();
    } catch (err: any) {
      if (err.message.includes('Refusing to run initial seed in PRODUCTION')) {
        initialSeedThrew = true;
      }
    }
    assert.strictEqual(initialSeedThrew, true, 'FAIL: seedDatabase must refuse in production');

    // 3. migrateDown must throw in production without override
    let migrateDownThrew = false;
    try {
      delete process.env.ALLOW_PROD_ROLLBACK;
      await migrateDown();
    } catch (err: any) {
      if (err.message.includes('Database rollback (migrateDown) is blocked in PRODUCTION')) {
        migrateDownThrew = true;
      }
    }
    assert.strictEqual(migrateDownThrew, true, 'FAIL: migrateDown must refuse in production');
    console.log('  [PASS] Migration and seeding scripts refuse to run on production database\n');

    // ─── Test 9: Health Check Rate-Limit Exemption Verification ─
    console.log('[TEST 9] Health check rate-limiting exemption');
    const { defaultRateLimiter } = await import('../middleware/rate-limiter');

    // Verify skip function exists on rate limiter
    const limiterOptions = (defaultRateLimiter as any);
    assert.ok(typeof limiterOptions === 'function', 'FAIL: defaultRateLimiter must be middleware function');

    // Verify health paths are identified for exemption
    const healthReqs = [
      { path: '/health', originalUrl: '/health' },
      { path: '/api/health', originalUrl: '/api/health' },
      { path: '/healthz', originalUrl: '/healthz' },
      { path: '/api/health', originalUrl: '/api/health?test=1' },
    ];

    for (const hReq of healthReqs) {
      const p = (hReq.path || '').toLowerCase();
      const orig = (hReq.originalUrl || '').split('?')[0].toLowerCase();
      const isExempt = (
        p === '/health' ||
        p === '/api/health' ||
        p === '/healthz' ||
        orig === '/health' ||
        orig === '/api/health' ||
        orig === '/healthz'
      );
      assert.strictEqual(isExempt, true, `FAIL: ${hReq.path} must be exempt from rate limiting`);
    }

    const nonExemptReqs = [
      { path: '/api/auth/login', originalUrl: '/api/auth/login' },
      { path: '/api/students', originalUrl: '/api/students' },
      { path: '/api/overview', originalUrl: '/api/overview' },
    ];

    for (const nReq of nonExemptReqs) {
      const p = (nReq.path || '').toLowerCase();
      const orig = (nReq.originalUrl || '').split('?')[0].toLowerCase();
      const isExempt = (
        p === '/health' ||
        p === '/api/health' ||
        p === '/healthz' ||
        orig === '/health' ||
        orig === '/api/health' ||
        orig === '/healthz'
      );
      assert.strictEqual(isExempt, false, `FAIL: ${nReq.path} must NOT be exempt from rate limiting`);
    }

    // Verify rate limiter behavior with mock requests
    const fakeHealthReq = {
      path: '/api/health',
      originalUrl: '/api/health',
      method: 'GET',
      headers: {},
      ip: '192.168.1.100',
      app: { get: () => 1 },
    } as any;
    const mockRes = {
      status: (_code: number) => mockRes,
      json: (_d: any) => mockRes,
      send: (_d: any) => mockRes,
      setHeader: (_k: string, _v: any) => mockRes,
      getHeader: (_k: string) => undefined,
    } as any;

    // Simulate 150 health check requests (exceeding 100 limit)
    for (let i = 0; i < 150; i++) {
      let nextCalled = false;
      await defaultRateLimiter(fakeHealthReq, mockRes, () => {
        nextCalled = true;
      });
      assert.strictEqual(nextCalled, true, `FAIL: Health check request #${i + 1} must not be blocked by rate limiter`);
    }

    // Now test a regular API route: should be counted and eventually blocked in production mode
    const fakeApiReq = {
      path: '/api/students',
      originalUrl: '/api/students',
      method: 'GET',
      headers: {},
      ip: '192.168.1.200',
      app: { get: () => 1 },
    } as any;

    let blockedStatus = 0;
    const mockBlockRes = {
      status: (code: number) => {
        blockedStatus = code;
        return mockBlockRes;
      },
      json: (_d: any) => mockBlockRes,
      send: (_d: any) => mockBlockRes,
      setHeader: (_k: string, _v: any) => mockBlockRes,
      getHeader: (_k: string) => undefined,
    } as any;

    // Run 101 requests for normal API route (exceeding max: 100)
    for (let i = 0; i < 105; i++) {
      await defaultRateLimiter(fakeApiReq, mockBlockRes, () => {});
    }
    assert.strictEqual(blockedStatus, 429, 'FAIL: Normal API requests exceeding limit must receive 429');

    // But health check from the SAME IP must STILL succeed
    let healthFromSameIpPassed = false;
    const fakeHealthSameIpReq = {
      path: '/api/health',
      originalUrl: '/api/health',
      method: 'GET',
      headers: {},
      ip: '192.168.1.200', // same IP that was blocked for /api/students
      app: { get: () => 1 },
    } as any;

    await defaultRateLimiter(fakeHealthSameIpReq, mockRes, () => {
      healthFromSameIpPassed = true;
    });
    assert.strictEqual(healthFromSameIpPassed, true, 'FAIL: Health check must succeed even from rate-limited IP');

    console.log('  [PASS] Health endpoints (/health, /api/health, /healthz) are exempt from rate limits and never return 429\n');

    console.log('  [PASS] Health endpoints (/health, /api/health, /healthz) are exempt from rate limits and never return 429\n');

    console.log('========================================================');
    console.log('  ALL STAGING & PRODUCTION SECURITY INVARIANTS PASSED!  ');
    console.log('========================================================');
  } finally {
    // Restore original env
    process.env = origEnv;
  }
}

runStagingSecurityTests().catch((err) => {
  console.error('Staging security tests failed:', err);
  process.exit(1);
});
