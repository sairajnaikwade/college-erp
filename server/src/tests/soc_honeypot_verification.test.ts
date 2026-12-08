process.env.SOC_COPILOT_WEBSITE_ID = 'WEB-003';

import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import app from '../app';
import { env } from '../config/environment';
import { diversionRepository } from '../repositories/diversion.repository';
import { generateToken } from '../utils/token';
import { userRepository } from '../repositories/user.repository';
import { SocEventPayload } from '../services/socCopilot.service';
import { telemetryService } from '../services/telemetry.service';

function createHmacSignature(rawBody: string, timestamp: string, secret: string): string {
  const canonicalMessage = `${timestamp}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(canonicalMessage, 'utf8').digest('hex');
}

async function runHoneypotVerification(): Promise<void> {
  console.log('========================================================================');
  console.log('SOC–ERP Honeypot API Contract Alignment & Verification Suite');
  console.log('Target: SSGM College ERP (WEB-003)');
  console.log('========================================================================\n');

  const origFetch = globalThis.fetch;
  const capturedTelemetry: SocEventPayload[] = [];

  // Capture outgoing SOC telemetry (pass-through for local server requests)
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const urlStr = String(input);
    if (urlStr.includes('127.0.0.1') || urlStr.includes('localhost')) {
      return origFetch(input, init);
    }
    try {
      const payload = JSON.parse(String(init?.body || '{}')) as SocEventPayload;
      capturedTelemetry.push(payload);
    } catch {}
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

  try {
    // ──────────────────────────────────────────────────────────────────────────
    // 1. Verify Authentication & Strict HMAC Contract (Identical to SOC)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('Test 1: Verify Strict HMAC Authentication on /api/soc/response/divert-honeypot');

    const testTimestamp = Math.floor(Date.now() / 1000).toString();
    const validExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    const testSessionA = `sess-attacker-${Date.now()}`;
    const testSessionB = `sess-innocent-${Date.now()}`;
    const testResponseIdA = `resp-div-${Date.now()}`;
    const testNonceA = `nonce-div-${Date.now()}`;
    const testIdempKeyA = `idemp-div-${Date.now()}`;
    const testIncidentIdA = 'INC-2026-HONEYPOT-CONTRACT-01';

    const validDivertBody = JSON.stringify({
      response_id: testResponseIdA,
      nonce: testNonceA,
      idempotency_key: testIdempKeyA,
      action: 'DIVERT_HONEYPOT',
      website_id: 'WEB-003',
      session_id: testSessionA,
      user_id: 'demo.student@college.edu',
      incident_id: testIncidentIdA,
      reason: 'Repeated unauthorized access detection',
      severity: 'HIGH',
      expires_at: validExpiresAt,
    });

    // 1a. Missing HMAC headers -> 401
    const missingHeadersRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: validDivertBody,
    });
    assert.strictEqual(missingHeadersRes.status, 401, 'Missing HMAC headers must return 401');
    console.log('  [PASS] Missing headers rejected with 401 Unauthorized');

    // 1b. Tampered signature -> 401
    const tamperedSigRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': 'deadbeef0123456789abcdef0123456789abcdef0123456789abcdef01234567',
      },
      body: validDivertBody,
    });
    assert.strictEqual(tamperedSigRes.status, 401, 'Tampered HMAC signature must return 401');
    console.log('  [PASS] Tampered signature rejected with 401 Unauthorized');

    // 1c. Expired timestamp (> 5 min skew) -> 401
    const expiredTimestamp = Math.floor((Date.now() - 400 * 1000) / 1000).toString();
    const expiredSig = createHmacSignature(validDivertBody, expiredTimestamp, responseSecret);
    const expiredRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': expiredTimestamp,
        'X-SOC-Signature': expiredSig,
      },
      body: validDivertBody,
    });
    assert.strictEqual(expiredRes.status, 401, 'Expired timestamp must return 401');
    console.log('  [PASS] Expired timestamp (>5m) rejected with 401 Unauthorized');

    // 1d. Alternative key derivation (sha256-derived) -> 401 (proves derivations are eliminated)
    const derivedKey = crypto.createHash('sha256').update(responseSecret).digest('hex');
    const derivedSig = createHmacSignature(validDivertBody, testTimestamp, derivedKey);
    const derivedRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': derivedSig,
      },
      body: validDivertBody,
    });
    assert.strictEqual(derivedRes.status, 401, 'Derived key HMAC signature must be rejected with 401');
    console.log('  [PASS] Alternative derived-key signature strictly rejected with 401 Unauthorized');

    // ──────────────────────────────────────────────────────────────────────────
    // 2. Tenant Isolation Enforcement (Reject WEB-001 & WEB-002)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 2: Tenant Isolation — Reject Non-WEB-003 Website IDs');
    const foreignTenantBody = JSON.stringify({
      response_id: `resp-foreign-${Date.now()}`,
      action: 'DIVERT_HONEYPOT',
      website_id: 'WEB-001',
      session_id: 'sess-foreign-001',
    });
    const foreignTenantSig = createHmacSignature(foreignTenantBody, testTimestamp, responseSecret);
    const foreignTenantRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': foreignTenantSig,
      },
      body: foreignTenantBody,
    });
    assert.strictEqual(foreignTenantRes.status, 403, 'Foreign tenant WEB-001 must return 403');
    const foreignJson: any = await foreignTenantRes.json();
    assert.strictEqual(foreignJson.status, 'FAILED');
    console.log('  [PASS] Website ID WEB-001 strictly rejected with 403 Forbidden');

    // ──────────────────────────────────────────────────────────────────────────
    // 3. Exact SOC Primary Contract: POST /api/soc/response/divert-honeypot
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 3: Exact Primary Endpoint: POST /api/soc/response/divert-honeypot');
    const validSig = createHmacSignature(validDivertBody, testTimestamp, responseSecret);
    const divertRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': validSig,
      },
      body: validDivertBody,
    });
    assert.strictEqual(divertRes.status, 200, 'Valid divert-honeypot must return 200');
    const divertJson: any = await divertRes.json();
    assert.strictEqual(divertJson.success, true);
    assert.strictEqual(divertJson.response_id, testResponseIdA);
    assert.strictEqual(divertJson.action, 'DIVERT_HONEYPOT');
    assert.strictEqual(divertJson.status, 'APPLIED');
    assert.strictEqual(divertJson.session_id, testSessionA);
    console.log('  [PASS] /api/soc/response/divert-honeypot succeeded with exact SOC contract payload');

    // 3b. Verify telemetry was emitted (allow async DB persistence to remote Postgres before forwarding)
    let startTelemetry = capturedTelemetry.find((t) => t.event_type === 'HONEYPOT_SESSION_STARTED');
    for (let i = 0; i < 50 && !startTelemetry; i++) {
      await new Promise((r) => setTimeout(r, 100));
      startTelemetry = capturedTelemetry.find((t) => t.event_type === 'HONEYPOT_SESSION_STARTED');
    }
    assert.ok(startTelemetry, 'HONEYPOT_SESSION_STARTED telemetry must be recorded');
    assert.strictEqual(startTelemetry.website_id, 'WEB-003');
    console.log('  [PASS] Emitted HONEYPOT_SESSION_STARTED telemetry for WEB-003');

    // ──────────────────────────────────────────────────────────────────────────
    // 4. Replay & Idempotency Check
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 4: Replay Protection & Idempotency');
    const replayRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': validSig,
      },
      body: validDivertBody,
    });
    assert.strictEqual(replayRes.status, 200, 'Replay must return 200 idempotent APPLIED');
    const replayJson: any = await replayRes.json();
    assert.strictEqual(replayJson.success, true);
    assert.strictEqual(replayJson.status, 'APPLIED');
    console.log('  [PASS] Duplicate response_id returned idempotent APPLIED response');

    // ──────────────────────────────────────────────────────────────────────────
    // 5. Exact-Session Isolation: Diverted Session A vs Innocent Session B
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 5: Exact-Session Defense Scope & Enforcement');
    // Fetch a valid user ID from DB or use fallback
    const studentUser = await userRepository.findByEmailOrUsername('student1@college.edu');
    const testUserId = studentUser?.id || '00000000-0000-0000-0000-000000000001';

    const tokenA = generateToken({
      userId: testUserId,
      username: 'student1',
      email: 'student1@college.edu',
      role: 'STUDENT',
      sessionId: testSessionA,
    });

    const tokenB = generateToken({
      userId: testUserId,
      username: 'student1',
      email: 'student1@college.edu',
      role: 'STUDENT',
      sessionId: testSessionB,
    });

    // Session A accesses protected live ERP API (/api/notices) -> 403 Diverted
    const accessARes = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(accessARes.status, 403, 'Diverted session accessing real API must receive 403');
    const accessAJson: any = await accessARes.json();
    assert.strictEqual(accessAJson.diverted, true, 'Response must flag diverted=true');
    assert.strictEqual(accessAJson.redirectTo, '/decoy/portal', 'Response must indicate redirectTo=/decoy/portal');
    console.log('  [PASS] Diverted Session A blocked from real ERP APIs with HTTP 403 & redirectTo: /decoy/portal');

    // Concurrent Session B accesses protected live ERP API (/api/notices) -> Allowed
    const accessBRes = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.notStrictEqual(accessBRes.status, 403, 'Session B must NOT be blocked or diverted');
    console.log('  [PASS] Concurrent Session B for the same account remains unaffected (no account-wide disruption)');

    // ──────────────────────────────────────────────────────────────────────────
    // 6. Decoy Module APIs (Permitted for Diverted Session)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 6: Decoy Module Access & Session Status');
    const statusRes = await fetch(`${baseUrl}/api/decoy/session-status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(statusRes.status, 200);
    const statusJson: any = await statusRes.json();
    assert.strictEqual(statusJson.diverted, true);
    assert.strictEqual(statusJson.redirectTo, '/decoy/portal');
    console.log('  [PASS] /api/decoy/session-status confirms session is diverted');

    const decoyStudentsRes = await fetch(`${baseUrl}/api/decoy/students`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(decoyStudentsRes.status, 200);
    const decoyStudentsJson: any = await decoyStudentsRes.json();
    assert.ok(decoyStudentsJson.data.length >= 5);
    console.log('  [PASS] Decoy student roster returns synthetic records without exposing real data');

    // ──────────────────────────────────────────────────────────────────────────
    // 7. Exact SOC Primary Contract: POST /api/soc/response/release-honeypot
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 7: Exact Primary Endpoint: POST /api/soc/response/release-honeypot');
    const testReleaseResponseId = `resp-rel-${Date.now()}`;
    const validReleaseBody = JSON.stringify({
      response_id: testReleaseResponseId,
      nonce: `nonce-rel-${Date.now()}`,
      idempotency_key: `idemp-rel-${Date.now()}`,
      action: 'RELEASE_HONEYPOT',
      website_id: 'WEB-003',
      session_id: testSessionA,
      incident_id: testIncidentIdA,
      reason: 'SOC Analyst finished forensics investigation',
      expires_at: validExpiresAt,
    });
    const releaseSig = createHmacSignature(validReleaseBody, testTimestamp, responseSecret);
    const releaseRes = await fetch(`${baseUrl}/api/soc/response/release-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': releaseSig,
      },
      body: validReleaseBody,
    });
    assert.strictEqual(releaseRes.status, 200, 'Valid release-honeypot must return 200');
    const releaseJson: any = await releaseRes.json();
    assert.strictEqual(releaseJson.success, true);
    assert.strictEqual(releaseJson.response_id, testReleaseResponseId);
    assert.strictEqual(releaseJson.action, 'RELEASE_HONEYPOT');
    assert.strictEqual(releaseJson.status, 'APPLIED');
    assert.strictEqual(releaseJson.session_id, testSessionA);
    console.log('  [PASS] /api/soc/response/release-honeypot released Session A with exact contract');

    // Verify Session A is now released
    const statusAfterReleaseRes = await fetch(`${baseUrl}/api/decoy/session-status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const statusAfterReleaseJson: any = await statusAfterReleaseRes.json();
    assert.strictEqual(statusAfterReleaseJson.diverted, false, 'Status must report diverted=false after release');
    console.log('  [PASS] Session status confirms diverted: false');

    // Verify Session A can now access real ERP APIs
    const accessAfterRelease = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.notStrictEqual(accessAfterRelease.status, 403, 'Session A must regain live access after release');
    console.log('  [PASS] Session A live ERP access restored completely');

    // ──────────────────────────────────────────────────────────────────────────
    // 8. Backward Compatibility: Aliases (/divert-session and /release-session)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 8: Verify Compatibility Aliases (/divert-session and /release-session)');
    const aliasSession = `sess-alias-${Date.now()}`;
    const aliasDivertBody = JSON.stringify({
      response_id: `resp-alias-div-${Date.now()}`,
      website_id: 'WEB-003',
      session_id: aliasSession,
      expires_at: validExpiresAt,
    });
    const aliasDivertSig = createHmacSignature(aliasDivertBody, testTimestamp, responseSecret);
    const aliasDivertRes = await fetch(`${baseUrl}/api/soc/response/divert-session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': aliasDivertSig,
      },
      body: aliasDivertBody,
    });
    assert.strictEqual(aliasDivertRes.status, 200, 'Alias /divert-session must return 200');
    assert.strictEqual(await diversionRepository.isSessionDiverted(aliasSession), true);
    console.log('  [PASS] Alias /api/soc/response/divert-session functional');

    const aliasReleaseBody = JSON.stringify({
      response_id: `resp-alias-rel-${Date.now()}`,
      website_id: 'WEB-003',
      session_id: aliasSession,
      expires_at: validExpiresAt,
    });
    const aliasReleaseSig = createHmacSignature(aliasReleaseBody, testTimestamp, responseSecret);
    const aliasReleaseRes = await fetch(`${baseUrl}/api/soc/response/release-session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': aliasReleaseSig,
      },
      body: aliasReleaseBody,
    });
    assert.strictEqual(aliasReleaseRes.status, 200, 'Alias /release-session must return 200');
    assert.strictEqual(await diversionRepository.isSessionDiverted(aliasSession), false);
    console.log('  [PASS] Alias /api/soc/response/release-session functional');

    // ──────────────────────────────────────────────────────────────────────────
    // 9. Command Expiry, Replay Protection (nonce/idempotency_key), & Concurrency
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 9: Command Expiry, Replay Conflicts, & Concurrent Duplicates');

    // 9a. Expired diversion command rejected
    const expiredDivertBody = JSON.stringify({
      response_id: `resp-exp-div-${Date.now()}`,
      website_id: 'WEB-003',
      session_id: `sess-exp-${Date.now()}`,
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });
    const expDivRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': createHmacSignature(expiredDivertBody, testTimestamp, responseSecret),
      },
      body: expiredDivertBody,
    });
    assert.strictEqual(expDivRes.status, 400, 'Expired diversion command must return 400');
    console.log('  [PASS] Expired diversion command rejected');

    // 9b. Expired release command rejected
    const expiredReleaseBody = JSON.stringify({
      response_id: `resp-exp-rel-${Date.now()}`,
      website_id: 'WEB-003',
      session_id: testSessionA,
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });
    const expRelRes = await fetch(`${baseUrl}/api/soc/response/release-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': createHmacSignature(expiredReleaseBody, testTimestamp, responseSecret),
      },
      body: expiredReleaseBody,
    });
    assert.strictEqual(expRelRes.status, 400, 'Expired release command must return 400');
    console.log('  [PASS] Expired release command rejected');

    // 9c. Malformed expiry rejected
    const malformedExpiryBody = JSON.stringify({
      response_id: `resp-bad-exp-${Date.now()}`,
      website_id: 'WEB-003',
      session_id: `sess-bad-exp-${Date.now()}`,
      expires_at: 'not-a-valid-timestamp',
    });
    const badExpRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': createHmacSignature(malformedExpiryBody, testTimestamp, responseSecret),
      },
      body: malformedExpiryBody,
    });
    assert.strictEqual(badExpRes.status, 400, 'Malformed expiry must return 400');
    console.log('  [PASS] Malformed expiry rejected');

    // 9d. Conflicting replay payload (same response_id, different session_id) rejected
    const conflictPayloadBody = JSON.stringify({
      response_id: testResponseIdA,
      nonce: testNonceA,
      idempotency_key: testIdempKeyA,
      action: 'DIVERT_HONEYPOT',
      website_id: 'WEB-003',
      session_id: `sess-different-${Date.now()}`,
      expires_at: validExpiresAt,
    });
    const conflictRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': createHmacSignature(conflictPayloadBody, testTimestamp, responseSecret),
      },
      body: conflictPayloadBody,
    });
    assert.strictEqual(conflictRes.status, 409, 'Conflicting replay payload must return 409');
    console.log('  [PASS] Conflicting replay payload rejected with 409 Conflict');

    // 9e. Duplicate nonce with different response_id rejected
    const dupNonceBody = JSON.stringify({
      response_id: `resp-dup-nonce-${Date.now()}`,
      nonce: testNonceA,
      action: 'DIVERT_HONEYPOT',
      website_id: 'WEB-003',
      session_id: testSessionA,
      expires_at: validExpiresAt,
    });
    const dupNonceRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': createHmacSignature(dupNonceBody, testTimestamp, responseSecret),
      },
      body: dupNonceBody,
    });
    assert.strictEqual(dupNonceRes.status, 409, 'Duplicate nonce with different response_id must return 409');
    console.log('  [PASS] Duplicate nonce with different response_id rejected with 409 Conflict');

    // 9f. Duplicate idempotency_key with conflicting payload rejected
    const dupIdempBody = JSON.stringify({
      response_id: `resp-dup-idemp-${Date.now()}`,
      idempotency_key: testIdempKeyA,
      action: 'DIVERT_HONEYPOT',
      website_id: 'WEB-003',
      session_id: `sess-conflict-${Date.now()}`,
      expires_at: validExpiresAt,
    });
    const dupIdempRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': createHmacSignature(dupIdempBody, testTimestamp, responseSecret),
      },
      body: dupIdempBody,
    });
    assert.strictEqual(dupIdempRes.status, 409, 'Duplicate idempotency_key conflict must return 409');
    console.log('  [PASS] Duplicate idempotency_key conflict rejected with 409 Conflict');

    // 9g. Concurrent duplicate requests apply action once without errors
    const concSession = `sess-conc-${Date.now()}`;
    const concBody = JSON.stringify({
      response_id: `resp-conc-${Date.now()}`,
      nonce: `nonce-conc-${Date.now()}`,
      idempotency_key: `idemp-conc-${Date.now()}`,
      action: 'DIVERT_HONEYPOT',
      website_id: 'WEB-003',
      session_id: concSession,
      expires_at: validExpiresAt,
    });
    const concSig = createHmacSignature(concBody, testTimestamp, responseSecret);
    const concResults = await Promise.all(
      [1, 2, 3].map(() =>
        fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-SOC-Timestamp': testTimestamp,
            'X-SOC-Signature': concSig,
          },
          body: concBody,
        })
      )
    );
    for (const r of concResults) {
      assert.strictEqual(r.status, 200, 'Concurrent duplicate requests must all resolve cleanly with 200 APPLIED');
    }
    assert.strictEqual(await diversionRepository.isSessionDiverted(concSession), true);
    // Clean up concurrent test session
    const concRelBody = JSON.stringify({
      response_id: `resp-conc-rel-${Date.now()}`,
      website_id: 'WEB-003',
      session_id: concSession,
      expires_at: validExpiresAt,
    });
    await fetch(`${baseUrl}/api/soc/response/release-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': testTimestamp,
        'X-SOC-Signature': createHmacSignature(concRelBody, testTimestamp, responseSecret),
      },
      body: concRelBody,
    });
    console.log('  [PASS] Concurrent duplicate requests serialized safely (applied once)');

    // ──────────────────────────────────────────────────────────────────────────
    // 10. Exact session_id Propagation & Custom Actor Merge in Telemetry
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\nTest 10: Exact session_id & Custom Actor Propagation in Telemetry');
    const emittedSessionId = `sess-telemetry-${Date.now()}`;
    const emittedEvent = telemetryService.emit({
      eventType: 'FEE_STATUS_TAMPERING',
      result: 'ALLOWED',
      userId: testUserId,
      userRole: 'STUDENT',
      targetModule: 'fees',
      resourceType: 'FEE',
      resourceId: 'fee-123',
      actor: {
        user_id: testUserId,
        email: 'student1@college.edu',
        role: 'STUDENT',
        customFlag: 'retained',
      },
      metadata: {
        sessionId: emittedSessionId,
      },
    });
    assert.strictEqual(emittedEvent.session_id, emittedSessionId, 'Top-level session_id must be populated');
    assert.strictEqual(emittedEvent.actor?.session_id, emittedSessionId, 'actor.session_id must be merged');
    assert.strictEqual(emittedEvent.actor?.sessionId, emittedSessionId, 'actor.sessionId must be merged');
    assert.strictEqual((emittedEvent.actor as any)?.customFlag, 'retained', 'Custom actor fields must be retained');
    console.log('  [PASS] Top-level session_id and custom actor fields preserved');

    console.log('\n========================================================================');
    console.log('ALL 10 SOC–ERP HONEYPOT CONTRACT VERIFICATION TESTS PASSED');
    console.log('========================================================================');
  } finally {
    globalThis.fetch = origFetch;
    server.close();
  }
}

runHoneypotVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Test Suite Failed:', err);
    process.exit(1);
  });
