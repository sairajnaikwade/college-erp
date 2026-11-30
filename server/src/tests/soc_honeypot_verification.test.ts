import assert from 'assert';
import crypto from 'crypto';
import { diversionRepository } from '../repositories/diversion.repository';
import { socResponseService } from '../services/socResponse.service';
import { decoyService } from '../services/decoy.service';
import { socCopilotService, SocEventPayload } from '../services/socCopilot.service';
import { telemetryService } from '../services/telemetry.service';

async function runHoneypotVerification(): Promise<void> {
  console.log('========================================================================');
  console.log('SOC CoPilot Honeypot & Exact-Session Diversion Verification Suite');
  console.log('Target: SSGM College ERP (WEB-003)');
  console.log('========================================================================\n');

  const origFetch = globalThis.fetch;
  const testSecret = process.env.SOC_RESPONSE_SECRET || process.env.SOC_COPILOT_SECRET || 'ssgm-erp-soc-secret-staging-2026';
  const capturedEvents: Array<{ url: string; headers: Record<string, string>; payload: SocEventPayload }> = [];

  try {
    // Intercept outbound telemetry to verify HONEYPOT events
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      const payload = JSON.parse(String(init?.body || '{}')) as SocEventPayload;
      capturedEvents.push({ url: String(input), headers, payload });
      return new Response(JSON.stringify({ success: true, message: 'Event ingested' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    // ──────────────────────────────────────────────────────────────────────────
    // Scenario 1: Tenant Validation (Strict WEB-003 Enforcement)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('Scenario 1: Tenant Isolation — Reject Non-WEB-003 Diversion Commands');
    const fakeTenantResult = await socResponseService.divertSession({
      session_id: 'sess-test-tenant-001',
      website_id: 'WEB-001',
      response_id: 'resp-fake-tenant-001',
      incident_id: 'INC-2026-9999',
    });
    assert.strictEqual(fakeTenantResult.success, false, 'Non-WEB-003 must be rejected');
    assert.strictEqual(fakeTenantResult.status, 'FAILED');
    console.log('  [PASS] Tenant WEB-001 rejected correctly. WEB-003 strictly enforced.');

    // ──────────────────────────────────────────────────────────────────────────
    // Scenario 2: Exact-Session Diversion Execution
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 2: Exact-Session Diversion Execution');
    const testSessionA = `sess-attacker-${Date.now()}`;
    const testSessionB = `sess-innocent-${Date.now()}`;
    const testUserId = '00000000-0000-0000-0000-000000000001';
    const testResponseId = `resp-div-${Date.now()}`;
    const testIncidentId = 'INC-2026-HONEYPOT-01';

    const divertResult = await socResponseService.divertSession({
      session_id: testSessionA,
      user_id: testUserId,
      website_id: 'WEB-003',
      response_id: testResponseId,
      incident_id: testIncidentId,
      reason: 'Automated SOC isolation after credential brute-force',
      severity: 'HIGH',
    });

    assert.strictEqual(divertResult.success, true, 'Diversion should succeed for WEB-003');
    assert.strictEqual(divertResult.action, 'DIVERT_SESSION');
    assert.strictEqual(divertResult.status, 'APPLIED');
    console.log(`  [PASS] Session ${testSessionA} successfully marked as diverted`);

    // Verify session A is diverted
    const isADiverted = await diversionRepository.isSessionDiverted(testSessionA);
    assert.strictEqual(isADiverted, true, 'Session A must report isDiverted=true');
    console.log('  [PASS] Repository and active cache confirm Session A is diverted');

    // Verify telemetry HONEYPOT_SESSION_STARTED was emitted
    const startedEvent = capturedEvents.find((e) => e.payload.event_type === 'HONEYPOT_SESSION_STARTED');
    assert.ok(startedEvent, 'HONEYPOT_SESSION_STARTED event must be emitted');
    assert.strictEqual(startedEvent?.payload.website_id, 'WEB-003');
    console.log('  [PASS] HONEYPOT_SESSION_STARTED telemetry dispatched with WEB-003');

    // ──────────────────────────────────────────────────────────────────────────
    // Scenario 3: Exact-Session Isolation (Session B Unaffected)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 3: Exact-Session Scope Verification');
    const isBDiverted = await diversionRepository.isSessionDiverted(testSessionB);
    assert.strictEqual(isBDiverted, false, 'Concurrent Session B for same/other user must NOT be diverted');
    console.log(`  [PASS] Session ${testSessionB} is NOT diverted (No account-wide collateral disruption)`);

    // ──────────────────────────────────────────────────────────────────────────
    // Scenario 4: Replay & Idempotency Check
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 4: Replay & Idempotency Check');
    const replayResult = await socResponseService.divertSession({
      session_id: testSessionA,
      user_id: testUserId,
      website_id: 'WEB-003',
      response_id: testResponseId,
      incident_id: testIncidentId,
    });
    assert.strictEqual(replayResult.success, true, 'Replayed command must return idempotent success');
    assert.strictEqual(replayResult.status, 'APPLIED');
    console.log('  [PASS] Duplicate response_id returned idempotent APPLIED response');

    // ──────────────────────────────────────────────────────────────────────────
    // Scenario 5: Decoy Synthetic Data & Interaction Telemetry
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 5: Decoy Synthetic Portal & Telemetry');
    const mockReq: any = {
      sessionId: testSessionA,
      user: { id: testUserId, role: 'STUDENT', sessionId: testSessionA },
      headers: { 'user-agent': 'Automated-Test-Agent' },
      ip: '127.0.0.1',
    };

    // 5a. Student Directory
    const students = decoyService.getStudents(mockReq);
    assert.ok(students.length >= 5, 'Synthetic student roster must return records');
    assert.ok(students[0].name.startsWith('Aarav') || students[0].name.length > 3);
    console.log(`  [PASS] Retrieved ${students.length} synthetic student profiles`);

    // 5b. Attendance Toggle
    const attendanceRecords = decoyService.getAttendance(mockReq);
    assert.ok(attendanceRecords.length > 0, 'Synthetic attendance must return records');
    const updatedAtt = decoyService.updateAttendance(attendanceRecords[0].id, 'ABSENT', mockReq);
    assert.strictEqual(updatedAtt?.status, 'ABSENT');
    console.log('  [PASS] Simulated attendance update recorded in decoy state');

    // 5c. Marks Editing
    const marksRecords = decoyService.getMarks(mockReq);
    assert.ok(marksRecords.length > 0, 'Synthetic marks must return records');
    const updatedMark = decoyService.updateMarks(marksRecords[0].id, 29.5, mockReq);
    assert.strictEqual(updatedMark?.obtainedMarks, 29.5);
    console.log('  [PASS] Simulated marks tampering recorded in decoy state');

    // 5d. Fee Reconciliation
    const feeRecords = decoyService.getFees(mockReq);
    assert.ok(feeRecords.length > 0, 'Synthetic fee records must return records');
    const updatedFee = decoyService.updateFeeStatus(feeRecords[0].id, 'PAID', feeRecords[0].totalAmount, mockReq);
    assert.strictEqual(updatedFee?.paymentStatus, 'PAID');
    assert.strictEqual(updatedFee?.outstandingAmount, 0);
    console.log('  [PASS] Simulated fee payment recorded in decoy state');

    // 5e. Safe Synthetic Document Download
    const docRecords = decoyService.getDocuments(mockReq);
    assert.ok(docRecords.length > 0, 'Synthetic document records must return records');
    const downloaded = decoyService.downloadDocument(docRecords[0].id, mockReq);
    assert.ok(downloaded?.fileBuffer && downloaded.fileBuffer.length > 50);
    console.log(`  [PASS] Synthetic PDF generated (${downloaded?.fileBuffer.length} bytes) without real data exposure`);

    // ──────────────────────────────────────────────────────────────────────────
    // Scenario 6: Analyst Release Execution
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nScenario 6: Analyst Release Command Execution');
    const releaseResponseId = `resp-rel-${Date.now()}`;
    const releaseResult = await socResponseService.releaseSession({
      session_id: testSessionA,
      website_id: 'WEB-003',
      response_id: releaseResponseId,
      incident_id: testIncidentId,
      reason: 'Security Analyst completed triage; honeypot session concluded',
    });

    assert.strictEqual(releaseResult.success, true, 'Release must succeed');
    assert.strictEqual(releaseResult.action, 'RELEASE_SESSION');
    assert.strictEqual(releaseResult.status, 'APPLIED');

    // Verify session A is no longer diverted
    const isAStillDiverted = await diversionRepository.isSessionDiverted(testSessionA);
    assert.strictEqual(isAStillDiverted, false, 'Session A must be released');
    console.log(`  [PASS] Session ${testSessionA} successfully released and restored to live access`);

    // Verify HONEYPOT_SESSION_ENDED telemetry
    const endedEvent = capturedEvents.find((e) => e.payload.event_type === 'HONEYPOT_SESSION_ENDED');
    assert.ok(endedEvent, 'HONEYPOT_SESSION_ENDED event must be emitted');
    assert.strictEqual(endedEvent?.payload.website_id, 'WEB-003');
    console.log('  [PASS] HONEYPOT_SESSION_ENDED telemetry dispatched with WEB-003');

    console.log('\n========================================================================');
    console.log('ALL 6 HONEYPOT INTEGRATION SCENARIOS PASSED WITH ZERO FAILURES');
    console.log('========================================================================');
  } finally {
    globalThis.fetch = origFetch;
  }
}

runHoneypotVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Test Suite Failed:', err);
    process.exit(1);
  });
