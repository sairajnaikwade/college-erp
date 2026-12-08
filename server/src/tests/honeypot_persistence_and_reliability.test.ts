process.env.SOC_COPILOT_WEBSITE_ID = 'WEB-003';

import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import app from '../app';
import { env } from '../config/environment';
import { getPool } from '../config/database';
import { userRepository } from '../repositories/user.repository';
import { diversionRepository } from '../repositories/diversion.repository';
import { honeypotEventRepository } from '../repositories/honeypot-event.repository';
import { telemetryService } from '../services/telemetry.service';
import { generateToken } from '../utils/token';

function createHmacSignature(rawBody: string, timestamp: string, secret: string): string {
  const canonicalMessage = `${timestamp}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(canonicalMessage, 'utf8').digest('hex');
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runHoneypotPersistenceAndReliabilityTests(): Promise<void> {
  console.log('========================================================================');
  console.log('Honeypot Persistence, Reliable Forwarding & Isolation Test Suite');
  console.log('========================================================================\n');

  const origFetch = globalThis.fetch;
  let socShouldFail = false;
  const deliveredEventIds: string[] = [];

  // Intercept outgoing SOC telemetry calls while passing through localhost ERP HTTP calls
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const urlStr = String(input);
    if (urlStr.includes('127.0.0.1') || urlStr.includes('localhost')) {
      return origFetch(input, init);
    }

    if (socShouldFail) {
      return new Response(JSON.stringify({ success: false, error: 'SOC temporarily unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    try {
      const payload = JSON.parse(String(init?.body || '{}')) as { event_id?: string };
      if (payload.event_id) {
        deliveredEventIds.push(payload.event_id);
      }
    } catch {
      // Ignore parse error
    }

    return new Response(JSON.stringify({ success: true, message: 'Event ingested' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const responseSecret = env.socResponseSecret;

  const sessionA = `sess-hp-persist-a-${Date.now()}`;
  const sessionB = `sess-hp-persist-b-${Date.now()}`;

  try {
    const studentUser = await userRepository.findByEmailOrUsername('student1@college.edu');
    assert.ok(studentUser, 'student1@college.edu must exist');

    const tokenA = generateToken({
      userId: studentUser.id,
      username: studentUser.username,
      email: studentUser.email,
      role: studentUser.role,
      sessionId: sessionA,
    });

    const tokenB = generateToken({
      userId: studentUser.id,
      username: studentUser.username,
      email: studentUser.email,
      role: studentUser.role,
      sessionId: sessionB,
    });

    // ------------------------------------------------------------------------
    // 1. Divert Session A & verify all 6 honeypot event types are persisted
    // ------------------------------------------------------------------------
    console.log('Test 1: Persist all 6 honeypot event types & update soc_forwarded on delivery');
    const ts = Math.floor(Date.now() / 1000).toString();
    const divertBody = JSON.stringify({
      response_id: `resp-hp-div-${Date.now()}`,
      website_id: 'WEB-003',
      action: 'DIVERT_HONEYPOT',
      session_id: sessionA,
      user_id: studentUser.id,
      incident_id: 'INC-HP-PERSIST-01',
      reason: 'Automated persistence test',
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    const divertRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': ts,
        'X-SOC-Signature': createHmacSignature(divertBody, ts, responseSecret),
      },
      body: divertBody,
    });
    assert.strictEqual(divertRes.status, 200);

    // Page view telemetry
    const pvRes = await fetch(`${baseUrl}/api/decoy/telemetry`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        eventType: 'HONEYPOT_PAGE_VIEW',
        action: 'NAVIGATE_STUDENTS',
        targetModule: 'student_management',
        metadata: { searchQuery: 'Aarav' },
      }),
    });
    assert.strictEqual(pvRes.status, 200);

    // Resource access
    const stuRes = await fetch(`${baseUrl}/api/decoy/students`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(stuRes.status, 200);

    // Document download attempt
    const dlRes = await fetch(`${baseUrl}/api/decoy/documents/DOC-SYN-001/download`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(dlRes.status, 200);

    // Synthetic action (marks modification)
    const mrkRes = await fetch(`${baseUrl}/api/decoy/marks/MRK-SYN-001`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ obtainedMarks: 99 }),
    });
    assert.strictEqual(mrkRes.status, 200);

    // Wait for async persistence + forwarding
    await sleep(600);

    // ------------------------------------------------------------------------
    // 2. Per-session synthetic decoy isolation (Session B unaffected by Session A)
    // ------------------------------------------------------------------------
    console.log('Test 2: Per-session synthetic decoy state isolation');
    const marksBRes = await fetch(`${baseUrl}/api/decoy/marks`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(marksBRes.status, 200);
    const marksBJson = (await marksBRes.json()) as { data: Array<{ id: string; obtainedMarks: number }> };
    const markB = marksBJson.data.find((m) => m.id === 'MRK-SYN-001');
    assert.ok(markB && markB.obtainedMarks !== 99, 'Session B must not see Session A synthetic mark mutation');
    console.log('  [PASS] Decoy synthetic state is isolated per session');

    // ------------------------------------------------------------------------
    // 3. SOC Failure -> Event remains persisted with soc_forwarded = false -> Retry delivers once
    // ------------------------------------------------------------------------
    console.log('\nTest 3: Offline SOC retains events and retry forwards without duplicates');
    socShouldFail = true;

    const failedRes = await fetch(`${baseUrl}/api/decoy/fees`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(failedRes.status, 200);
    await sleep(600);

    const eventsBeforeRetry = await honeypotEventRepository.findBySessionId(sessionA);
    const failedFeeEvent = eventsBeforeRetry.find(
      (e) => e.event_type === 'HONEYPOT_RESOURCE_ACCESS' && e.target_module === 'fee_management'
    );
    assert.ok(failedFeeEvent, 'Fee decoy event must be persisted even when SOC is offline');
    assert.strictEqual(failedFeeEvent.soc_forwarded, false, 'soc_forwarded must remain false when SOC fails');
    assert.ok(failedFeeEvent.forward_attempts >= 1, 'forward_attempts must be incremented');
    assert.ok(failedFeeEvent.last_forward_error, 'last_forward_error must be recorded');
    console.log('  [PASS] Failed SOC delivery retained in honeypot_events with soc_forwarded=false');

    // Restore SOC and trigger overlapping concurrent retries to verify in-flight guard
    socShouldFail = false;
    const countBeforeRetry = deliveredEventIds.length;
    const [retryResult, overlappingResult] = await Promise.all([
      telemetryService.retryPendingHoneypotEvents(50),
      telemetryService.retryPendingHoneypotEvents(50),
    ]);
    assert.ok(retryResult.forwarded >= 1, 'Primary retry must forward pending event(s)');
    assert.strictEqual(overlappingResult.skipped, true, 'Overlapping retry must be skipped by in-flight guard');
    assert.strictEqual(overlappingResult.attempted, 0, 'Skipped retry must attempt 0 events');

    const reloadedFeeEvent = await honeypotEventRepository.findByEventId(failedFeeEvent.event_id);
    assert.strictEqual(reloadedFeeEvent?.soc_forwarded, true, 'soc_forwarded must become true after retry');
    assert.ok(reloadedFeeEvent?.soc_forwarded_at, 'soc_forwarded_at must be populated');

    // Subsequent retry must NOT re-deliver the already-forwarded event
    const countAfterFirstRetry = deliveredEventIds.length;
    assert.ok(countAfterFirstRetry > countBeforeRetry, 'First retry delivered the pending event');
    await telemetryService.retryPendingHoneypotEvents(50);
    const occurrences = deliveredEventIds.filter((id) => id === failedFeeEvent.event_id).length;
    assert.strictEqual(occurrences, 1, 'Retry must not duplicate already-forwarded event_id');
    console.log('  [PASS] Overlapping retry skipped by in-flight guard; pending event delivered once');

    // ------------------------------------------------------------------------
    // 4. Release Session A & verify HONEYPOT_SESSION_ENDED + 404 on non-diverted release
    // ------------------------------------------------------------------------
    console.log('\nTest 4: Release persistence & 404 contract for non-diverted session');
    const relTs = Math.floor(Date.now() / 1000).toString();
    const releaseBody = JSON.stringify({
      response_id: `resp-hp-rel-${Date.now()}`,
      website_id: 'WEB-003',
      action: 'RELEASE_HONEYPOT',
      session_id: sessionA,
      incident_id: 'INC-HP-PERSIST-01',
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    const relRes = await fetch(`${baseUrl}/api/soc/response/release-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': relTs,
        'X-SOC-Signature': createHmacSignature(releaseBody, relTs, responseSecret),
      },
      body: releaseBody,
    });
    assert.strictEqual(relRes.status, 200);
    await sleep(500);

    const allSessionAEvents = await honeypotEventRepository.findBySessionId(sessionA);
    const recordedTypes = new Set(allSessionAEvents.map((e) => e.event_type));
    for (const expectedType of [
      'HONEYPOT_SESSION_STARTED',
      'HONEYPOT_PAGE_VIEW',
      'HONEYPOT_RESOURCE_ACCESS',
      'HONEYPOT_DOWNLOAD_ATTEMPT',
      'HONEYPOT_ACTION',
      'HONEYPOT_SESSION_ENDED',
    ]) {
      assert.ok(recordedTypes.has(expectedType), `Expected persisted event type ${expectedType}`);
    }
    console.log('  [PASS] All 6 honeypot event types verified in honeypot_events table');

    // Releasing an already-released / non-diverted session must return 404
    const nonDivertedRelBody = JSON.stringify({
      response_id: `resp-hp-rel-404-${Date.now()}`,
      website_id: 'WEB-003',
      action: 'RELEASE_HONEYPOT',
      session_id: `sess-never-diverted-${Date.now()}`,
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    const rel404Res = await fetch(`${baseUrl}/api/soc/response/release-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': relTs,
        'X-SOC-Signature': createHmacSignature(nonDivertedRelBody, relTs, responseSecret),
      },
      body: nonDivertedRelBody,
    });
    assert.strictEqual(rel404Res.status, 404, 'Release of non-diverted session must return 404');
    console.log('  [PASS] Release of non-diverted session returns 404');

    // ------------------------------------------------------------------------
    // 5. Transaction rollback consistency check
    // ------------------------------------------------------------------------
    console.log('\nTest 5: Transaction rollback leaves no partial diversion or stale cache');
    const rollbackSession = `sess-rollback-${Date.now()}`;
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await diversionRepository.divertSession(
        {
          sessionId: rollbackSession,
          userId: studentUser.id,
          websiteId: 'WEB-003',
          incidentId: 'INC-ROLLBACK',
          responseId: `resp-rb-${Date.now()}`,
        },
        client
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const isDivertedAfterRollback = await diversionRepository.isSessionDiverted(rollbackSession);
    assert.strictEqual(isDivertedAfterRollback, false, 'Rolled-back diversion must not persist or remain cached');
    console.log('  [PASS] Rolled-back diversion left no DB row or stale cache entry');

    console.log('\n========================================================================');
    console.log('ALL HONEYPOT PERSISTENCE, FORWARDING & ISOLATION TESTS PASSED');
    console.log('========================================================================');
  } finally {
    globalThis.fetch = origFetch;
    server.close();
  }
}

runHoneypotPersistenceAndReliabilityTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Test Suite Failed:', err);
    process.exit(1);
  });
