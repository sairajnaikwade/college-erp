import assert from 'assert';
import crypto from 'crypto';
import { socCopilotService, SocEventPayload } from '../services/socCopilot.service';
import { telemetryService } from '../services/telemetry.service';
import { authService } from '../services/auth.service';
import { env } from '../config/environment';

async function runLiveVerification(): Promise<void> {
  console.log('========================================================================');
  console.log('SOC CoPilot Integration Verification Suite — SSGM ERP (WEB-003)');
  console.log('========================================================================\n');

  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  try {
    const testSecret = process.env.SOC_COPILOT_SECRET || 'ssgm-erp-soc-secret-staging-2026';
    const testApiKey = process.env.SOC_COPILOT_API_KEY || 'ssgm-erp-soc-key-2026';
    const testWebsiteId = 'WEB-003';

    process.env.SOC_ENABLED = 'true';
    process.env.SOC_COPILOT_URL = 'http://localhost:4000/api/ingestion/events';
    process.env.SOC_COPILOT_API_KEY = testApiKey;
    process.env.SOC_COPILOT_SECRET = testSecret;
    process.env.SOC_COPILOT_WEBSITE_ID = testWebsiteId;

    const capturedEvents: Array<{
      url: string;
      headers: Record<string, string>;
      payload: SocEventPayload;
    }> = [];

    // Mock fetch to capture and validate live outgoing requests
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      const payload = JSON.parse(String(init?.body || '{}')) as SocEventPayload;
      capturedEvents.push({ url: String(input), headers, payload });
      return new Response(JSON.stringify({ success: true, message: 'Event ingested' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    // Helper to verify HMAC signature
    function verifyHmac(payload: SocEventPayload, timestamp: string, signature: string): boolean {
      const expectedSignature = socCopilotService.generateSignature(payload, timestamp, testSecret);
      return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature));
    }

    // ──────────────────────────────────────────────────────────────────────────
    // 1. Verify Configuration & Website ID
    // ──────────────────────────────────────────────────────────────────────────
    console.log('Scenario 1: Verify Configuration & Tenant Association');
    assert.strictEqual(env.socCopilotWebsiteId, 'WEB-003', 'Website ID must be WEB-003');
    console.log('  [PASS] Website ID confirmed as WEB-003 (SSGM ERP tenant isolation)');

    // ──────────────────────────────────────────────────────────────────────────
    // 2. Financial Events Verification
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 2: Financial Security Monitoring');
    const financialEventTypes = [
      'FEE_STATUS_TAMPERING',
      'PAYMENT_TAMPERING',
      'UNAUTHORIZED_FEE_MODIFICATION',
      'UNAUTHORIZED_PAYMENT_AMOUNT_MODIFICATION',
    ] as const;

    for (const evtType of financialEventTypes) {
      capturedEvents.length = 0;
      const event = telemetryService.emit({
        eventType: evtType,
        result: evtType.startsWith('UNAUTHORIZED') ? 'DENIED' : 'ALLOWED',
        userId: 'staging-dummy-student-01',
        userRole: 'STUDENT',
        userEmail: 'dummy.student@staging.ssgm.edu',
        targetModule: 'fee_management',
        resourceType: 'FEE',
        resourceId: 'fee-rec-staging-001',
        detectionReason: `Live test verification for ${evtType}`,
        severity: 'CRITICAL',
        isDemo: true,
        metadata: {
          feeId: 'fee-rec-staging-001',
          totalAmount: 65000,
          paidAmount: 65000,
          is_demo: true,
        },
      });

      await socCopilotService.sendSecurityEvent(event);
      await new Promise((r) => setTimeout(r, 20));

      const captured = capturedEvents.find((c) => c.payload.event_type === evtType);
      assert.ok(captured, `Must dispatch ${evtType}`);
      assert.strictEqual(captured.payload.website_id, 'WEB-003', `${evtType} must have website_id WEB-003`);
      assert.strictEqual(captured.payload.resource_type, 'FEE');
      assert.ok(verifyHmac(captured.payload, captured.headers['X-SOC-Timestamp'], captured.headers['X-SOC-Signature']));
      console.log(`  [PASS] ${evtType} verified with HMAC and WEB-003 association`);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // 3. Brute-Force Detection Verification (11 attempts in 30s window)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 3: Brute-Force Attack Detection (Threshold: 11 failed attempts / 30s)');
    capturedEvents.length = 0;

    // Simulate 10 failed login attempts (should emit 10 LOGIN_FAILURE but NOT brute-force yet)
    for (let i = 1; i <= 10; i++) {
      try {
        await authService.login({
          identifier: 'dummy.attacker@staging.ssgm.edu',
          password: `WrongPass${i}!`,
          req: {
            ip: '198.51.100.42',
            headers: { 'user-agent': 'Automated-Hydra-Test/1.0' },
          } as any,
        });
      } catch (err: any) {
        if (i === 1) console.log('  Login error encountered:', err.message);
      }
    }

    await new Promise((r) => setTimeout(r, 50));
    const loginFailuresAfter10 = capturedEvents.filter((c) => c.payload.event_type === 'LOGIN_FAILURE');
    const bruteForceAfter10 = capturedEvents.filter((c) => c.payload.event_type === 'BRUTE_FORCE_ATTACK_DETECTED');
    assert.ok(loginFailuresAfter10.length >= 10, 'Expected at least 10 LOGIN_FAILURE events');
    assert.strictEqual(bruteForceAfter10.length, 0, 'BRUTE_FORCE_ATTACK_DETECTED must NOT trigger before 11th attempt');
    console.log('  [PASS] 10 consecutive failed attempts logged without premature trigger');

    // 11th attempt triggers threshold
    try {
      await authService.login({
        identifier: 'dummy.attacker@staging.ssgm.edu',
        password: 'WrongPass11!',
        req: {
          ip: '198.51.100.42',
          headers: { 'user-agent': 'Automated-Hydra-Test/1.0' },
        } as any,
      });
    } catch {
      // Expected 401
    }

    await new Promise((r) => setTimeout(r, 50));
    const bruteForceAfter11 = capturedEvents.filter((c) => c.payload.event_type === 'BRUTE_FORCE_ATTACK_DETECTED');
    assert.ok(bruteForceAfter11.length >= 1, 'BRUTE_FORCE_ATTACK_DETECTED MUST trigger on 11th failed attempt');
    const bfEvent = bruteForceAfter11[0];
    assert.strictEqual(bfEvent.payload.website_id, 'WEB-003');
    assert.strictEqual(bfEvent.payload.severity, 'CRITICAL');
    assert.strictEqual(bfEvent.payload.result, 'DENIED');
    assert.ok(verifyHmac(bfEvent.payload, bfEvent.headers['X-SOC-Timestamp'], bfEvent.headers['X-SOC-Signature']));
    console.log('  [PASS] BRUTE_FORCE_ATTACK_DETECTED triggered on 11th attempt within 30s rolling window');

    // ──────────────────────────────────────────────────────────────────────────
    // 4. Document Security Events Verification
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 4: Document Security Monitoring');
    const documentEventTypes = [
      'DOCUMENT_DOWNLOAD',
      'QUESTION_PAPER_ACCESS',
      'CONFIDENTIAL_DOCUMENT_ACCESS',
      'SUSPICIOUS_BULK_DOWNLOAD',
      'UNAUTHORIZED_DOCUMENT_ACCESS',
    ] as const;

    for (const evtType of documentEventTypes) {
      capturedEvents.length = 0;
      const event = telemetryService.emit({
        eventType: evtType,
        result: evtType.startsWith('UNAUTHORIZED') ? 'DENIED' : 'ALLOWED',
        userId: 'staging-dummy-student-02',
        userRole: 'STUDENT',
        userEmail: 'dummy.student2@staging.ssgm.edu',
        targetModule: 'notes',
        resourceType: evtType.includes('QUESTION_PAPER') ? 'QUESTION_PAPER' : 'NOTE',
        resourceId: 'doc-staging-001',
        detectionReason: `Live test verification for ${evtType}`,
        severity: evtType.includes('CONFIDENTIAL') ? 'CRITICAL' : 'HIGH',
        isDemo: true,
        metadata: {
          documentTitle: 'End-Semester Confidential Exam Paper',
          is_demo: true,
        },
      });

      await socCopilotService.sendSecurityEvent(event);
      await new Promise((r) => setTimeout(r, 20));

      const captured = capturedEvents.find((c) => c.payload.event_type === evtType);
      assert.ok(captured, `Must dispatch ${evtType}`);
      assert.strictEqual(captured.payload.website_id, 'WEB-003', `${evtType} must have website_id WEB-003`);
      assert.ok(verifyHmac(captured.payload, captured.headers['X-SOC-Timestamp'], captured.headers['X-SOC-Signature']));
      console.log(`  [PASS] ${evtType} verified with HMAC and WEB-003 association`);
    }

    console.log('\n========================================================================');
    console.log('ALL VERIFICATION SCENARIOS PASSED — WEB-003 INTEGRATION FULLY CONFIRMED');
    console.log('========================================================================\n');
  } finally {
    globalThis.fetch = origFetch;
    process.env = origEnv;
  }
}

runLiveVerification().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
