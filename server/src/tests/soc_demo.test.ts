import assert from 'assert';
import crypto from 'crypto';
import { socCopilotService, SocEventPayload } from '../services/socCopilot.service';
import { telemetryService } from '../services/telemetry.service';
import { env } from '../config/environment';
import { SecurityEventType } from '../types/security-events';

async function runSocDemoTests(): Promise<void> {
  console.log('Running SOC CoPilot Vulnerable-Demo Telemetry & HMAC Verification Suite...');

  // Save original env values
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  try {
    // 1. Verify production safety gate for SOC_VULNERABLE_DEMO_MODE
    process.env.NODE_ENV = 'production';
    process.env.SOC_VULNERABLE_DEMO_MODE = 'true';
    assert.strictEqual(
      env.socVulnerableDemoMode,
      false,
      'socVulnerableDemoMode MUST be false in production even if SOC_VULNERABLE_DEMO_MODE=true'
    );

    process.env.NODE_ENV = 'development';
    process.env.SOC_VULNERABLE_DEMO_MODE = 'true';
    assert.strictEqual(
      env.socVulnerableDemoMode,
      true,
      'socVulnerableDemoMode MUST be true when NODE_ENV=development and SOC_VULNERABLE_DEMO_MODE=true'
    );
    console.log('  [PASS] Environment isolation gate verified');

    // 2. Verify HMAC-SHA256 signing matches SOC CoPilot canonical format
    const testSecret = 'test-soc-secret-key';
    const testTimestamp = '2026-11-28T15:00:00.000Z';
    const samplePayload: SocEventPayload = {
      website_id: 'WEB-003',
      event_id: 'evt-123',
      user_id: 'user-demo-1',
      role: 'STUDENT',
      event_type: 'UNAUTHORIZED_ACCESS_ATTEMPT',
      target_module: 'admin',
      resource_type: 'USER',
      endpoint: '/api/admin/overview',
      method: 'GET',
      result: 'ALLOWED',
      timestamp: testTimestamp,
      detection_reason: 'DEMO_BROKEN_ACCESS_CONTROL_ADMIN_OVERVIEW',
      is_demo: true,
      metadata: { is_demo: true },
    };

    const sig = socCopilotService.generateSignature(samplePayload, testTimestamp, testSecret);
    const expectedKey = crypto.createHash('sha256').update(testSecret).digest('hex');
    const expectedSig = crypto
      .createHmac('sha256', expectedKey)
      .update(`${testTimestamp}.${JSON.stringify(samplePayload)}`)
      .digest('hex');
    assert.strictEqual(sig, expectedSig, 'HMAC signature must match canonical SHA-256 format');
    console.log('  [PASS] HMAC-SHA256 signature verification passed');

    // 3. Verify all required event types are accepted and dispatched with required headers & fields
    process.env.SOC_ENABLED = 'true';
    process.env.SOC_COPILOT_URL = 'http://localhost:4000';
    process.env.SOC_COPILOT_API_KEY = 'demo-api-key';
    process.env.SOC_COPILOT_SECRET = testSecret;
    process.env.SOC_COPILOT_WEBSITE_ID = 'WEB-003';

    const capturedRequests: Array<{ url: string; headers: Record<string, string>; body: SocEventPayload }> = [];

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      const body = JSON.parse(String(init?.body || '{}')) as SocEventPayload;
      capturedRequests.push({ url: String(input), headers, body });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const requiredEventTypes: SecurityEventType[] = [
      // Authentication & Brute Force
      'LOGIN_FAILURE',
      'BRUTE_FORCE_ATTACK_DETECTED',
      'LOGIN_SUCCESS',
      'LOGOUT',
      // Financial Security Monitoring
      'FEE_STATUS_TAMPERING',
      'PAYMENT_TAMPERING',
      'UNAUTHORIZED_FEE_MODIFICATION',
      'UNAUTHORIZED_PAYMENT_AMOUNT_MODIFICATION',
      // Document Security Monitoring
      'DOCUMENT_DOWNLOAD',
      'QUESTION_PAPER_ACCESS',
      'CONFIDENTIAL_DOCUMENT_ACCESS',
      'SUSPICIOUS_BULK_DOWNLOAD',
      'UNAUTHORIZED_DOCUMENT_ACCESS',
      // Access Control & Privilege Escalation
      'UNAUTHORIZED_ACCESS_ATTEMPT',
      'UNAUTHORIZED_DASHBOARD_ACCESS',
      'UNAUTHORIZED_ATTENDANCE_MODIFICATION',
      'UNAUTHORIZED_MARKS_MODIFICATION',
      'UNAUTHORIZED_RECORD_ACCESS',
      'PRIVILEGE_ESCALATION_ATTEMPT',
      'UNAUTHORIZED_FILE_ACCESS',
      'UNAUTHORIZED_QUIZ_ACCESS',
      'SUSPICIOUS_SESSION_ACTIVITY',
      'STUDENT_ACCESS_STAFF_DASHBOARD',
      'STUDENT_ACCESS_ADMIN_DASHBOARD',
      'STAFF_ACCESS_ADMIN_DASHBOARD',
    ];

    for (const evtType of requiredEventTypes) {
      const event = telemetryService.emit({
        eventType: evtType,
        result: evtType === 'PRIVILEGE_ESCALATION_ATTEMPT' || evtType === 'LOGIN_FAILURE' || evtType.startsWith('UNAUTHORIZED_') ? 'DENIED' : 'ALLOWED',
        userId: 'demo-student-uuid',
        userRole: 'STUDENT',
        targetModule: 'demo',
        resourceType: evtType.includes('FEE') || evtType.includes('PAYMENT') ? 'FEE' : evtType.includes('DOCUMENT') || evtType.includes('QUESTION_PAPER') ? 'QUESTION_PAPER' : 'USER',
        resourceId: 'res-demo-1',
        originalValue: evtType.includes('MODIFICATION') ? 'ABSENT' : undefined,
        modifiedValue: evtType.includes('MODIFICATION') ? 'PRESENT' : undefined,
        detectionReason: `TEST_${evtType}`,
        isDemo: true,
        metadata: { is_demo: true },
      });

      const res = await socCopilotService.sendSecurityEvent(event);
      assert.strictEqual(res.success, true, `Expected ${evtType} to be accepted and delivered`);
    }

    // Allow microtasks from telemetryService.emit async dispatch to settle
    await new Promise((r) => setTimeout(r, 50));

    assert.ok(capturedRequests.length >= requiredEventTypes.length, 'All required event types should be dispatched');
    for (const req of capturedRequests) {
      assert.strictEqual(req.url, 'http://localhost:4000/api/ingestion/events');
      assert.strictEqual(req.headers['X-SOC-API-Key'], 'demo-api-key');
      assert.ok(req.headers['X-SOC-Timestamp']);
      assert.ok(req.headers['X-SOC-Signature']);
      assert.strictEqual(req.body.website_id, 'WEB-003', 'Website ID must be WEB-003');
      assert.strictEqual(req.body.is_demo, true);
      assert.strictEqual(
        req.headers['X-SOC-Signature'],
        socCopilotService.generateSignature(req.body, req.headers['X-SOC-Timestamp'], testSecret),
        'Dispatched payload signature must verify against exact agreed contract'
      );
      const serialized = JSON.stringify(req.body);
      assert.ok(!serialized.includes('DemoUser@123'), 'Must never include passwords');
    }
    console.log(`  [PASS] All ${requiredEventTypes.length} event types dispatched, HMAC-verified, and associated with WEB-003`);

    // 4. Verify failed delivery is handled gracefully without throwing
    globalThis.fetch = (async () => {
      return new Response('Internal Server Error', { status: 500 });
    }) as typeof fetch;

    const failEvent = telemetryService.emit({
      eventType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
      result: 'ALLOWED',
      userId: 'demo-student-uuid',
      userRole: 'STUDENT',
      isDemo: true,
    });
    const failRes = await socCopilotService.sendSecurityEvent(failEvent);
    assert.strictEqual(failRes.success, false);
    assert.strictEqual(failRes.status, 500);
    console.log('  [PASS] Failed SOC delivery handled gracefully (fail-safe, non-blocking)');

    console.log('\nALL SOC DEMO TELEMETRY TESTS PASSED.');
  } finally {
    globalThis.fetch = origFetch;
    process.env = origEnv;
  }
}

runSocDemoTests().catch((err) => {
  console.error('SOC Demo Test Failed:', err);
  process.exit(1);
});
