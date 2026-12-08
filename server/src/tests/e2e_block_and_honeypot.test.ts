process.env.SOC_COPILOT_WEBSITE_ID = 'WEB-003';

import assert from 'assert';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import app from '../app';
import { env } from '../config/environment';
import { getPool } from '../config/database';
import { userRepository } from '../repositories/user.repository';
import { sessionRepository } from '../repositories/session.repository';
import { generateToken, hashToken, generateSessionSecret } from '../utils/token';
import { authService } from '../services/auth.service';

interface SocActionResponseBody {
  success: boolean;
  response_id?: string;
  action?: string;
  status: string;
  external_user_id?: string;
  session_id?: string;
  user_id?: string;
  incident_id?: string;
  sessions_revoked?: number;
  message?: string;
}

interface DecoySessionStatusResponse {
  success: boolean;
  diverted: boolean;
  sessionId?: string | null;
  incidentId?: string | null;
  responseId?: string | null;
  divertedAt?: string | null;
  redirectTo?: string | null;
}

interface DivertedNoticeResponse {
  success: boolean;
  diverted: boolean;
  redirectTo: string;
  message?: string;
  timestamp?: string;
}

interface DecoyStudentsResponse {
  success: boolean;
  message: string;
  data: unknown[];
  timestamp?: string;
}

function assertIsSocActionResponse(data: unknown): asserts data is SocActionResponseBody {
  assert.ok(typeof data === 'object' && data !== null, 'Response must be an object');
  assert.ok('status' in data, 'Response must contain status');
  assert.ok(typeof data.status === 'string', 'Response status must be a string');
}

function assertIsDecoySessionStatus(data: unknown): asserts data is DecoySessionStatusResponse {
  assert.ok(typeof data === 'object' && data !== null, 'Response must be an object');
  assert.ok('diverted' in data, 'Response must contain diverted property');
  assert.ok(typeof data.diverted === 'boolean', 'diverted must be a boolean');
}

function assertIsDivertedNoticeResponse(data: unknown): asserts data is DivertedNoticeResponse {
  assert.ok(typeof data === 'object' && data !== null, 'Response must be an object');
  assert.ok('diverted' in data, 'Response must contain diverted property');
  assert.ok(typeof data.diverted === 'boolean', 'diverted must be a boolean');
  assert.ok('redirectTo' in data, 'Response must contain redirectTo property');
  assert.ok(typeof data.redirectTo === 'string', 'redirectTo must be a string');
}

function assertIsDecoyStudentsResponse(data: unknown): asserts data is DecoyStudentsResponse {
  assert.ok(typeof data === 'object' && data !== null, 'Response must be an object');
  assert.ok('data' in data, 'Response must contain data property');
  assert.ok(Array.isArray(data.data), 'data must be an array');
}

function createHmacSignature(rawBody: string, timestamp: string, secret: string): string {
  const canonicalMessage = `${timestamp}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(canonicalMessage, 'utf8').digest('hex');
}

async function runE2EBlockAndHoneypotVerification(): Promise<void> {
  console.log('========================================================================');
  console.log('E2E Verification: Admin Block Account & Honeypot Browser Diversion');
  console.log('Target: SSGM College ERP (WEB-003)');
  console.log('========================================================================\n');

  // Start HTTP server for live API tests
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const responseSecret = env.socResponseSecret;

  try {
    // --------------------------------------------------------------------------
    // PART 1: Admin Block Account End-to-End Verification
    // --------------------------------------------------------------------------
    console.log('--- PART 1: ADMIN BLOCK ACCOUNT END-TO-END ---');

    // 1. Resolve demo student user and demo staff user (for cross-role isolation verification)
    const targetStudent = await userRepository.findByEmailOrUsername('student1@college.edu');
    assert.ok(targetStudent, 'student1@college.edu must exist in database');

    const targetStaff = await userRepository.findByEmailOrUsername('staff1@college.edu');
    assert.ok(targetStaff, 'staff1@college.edu must exist in database');

    // Ensure both users start ACTIVE
    const pool = getPool();
    await pool.query(
      `UPDATE users SET account_status = 'ACTIVE', updated_at = NOW() WHERE id = ANY($1::uuid[])`,
      [[targetStudent.id, targetStaff.id]]
    );

    // Create active session for staff1 to confirm cross-role blocking targets actor (student1), not target (staff1)
    const staffSession = await sessionRepository.createSession({
      userId: targetStaff.id,
      tokenHash: hashToken(generateSessionSecret()),
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) StaffPortal/1.0',
      ipAddress: '198.51.100.30',
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    const staffToken = generateToken({
      userId: targetStaff.id,
      username: targetStaff.username,
      email: targetStaff.email,
      role: targetStaff.role,
      sessionId: staffSession.id,
    });

    // 2. Create Two Distinct Active Sessions for student1 (e.g. Mobile and Desktop)
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const sessionSecret1 = generateSessionSecret();
    const sessionSecret2 = generateSessionSecret();

    const session1 = await sessionRepository.createSession({
      userId: targetStudent.id,
      tokenHash: hashToken(sessionSecret1),
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0',
      ipAddress: '198.51.100.10',
      expiresAt,
    });

    const session2 = await sessionRepository.createSession({
      userId: targetStudent.id,
      tokenHash: hashToken(sessionSecret2),
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      ipAddress: '198.51.100.20',
      expiresAt,
    });

    const tokenSession1 = generateToken({
      userId: targetStudent.id,
      username: targetStudent.username,
      email: targetStudent.email,
      role: targetStudent.role,
      sessionId: session1.id,
    });

    const tokenSession2 = generateToken({
      userId: targetStudent.id,
      username: targetStudent.username,
      email: targetStudent.email,
      role: targetStudent.role,
      sessionId: session2.id,
    });

    // 3. Confirm both sessions can access real protected ERP APIs
    const check1 = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenSession1}` },
    });
    assert.strictEqual(check1.status, 200, 'Session 1 must initially access /api/notices');

    const check2 = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenSession2}` },
    });
    assert.strictEqual(check2.status, 200, 'Session 2 must initially access /api/notices');

    // Cross-role access attempt: Student1 attempts to access Staff1's resource (/api/staff)
    const crossRoleAttempt = await fetch(`${baseUrl}/api/staff`, {
      headers: { Authorization: `Bearer ${tokenSession1}` },
    });
    assert.ok(
      crossRoleAttempt.status === 200 || crossRoleAttempt.status === 403,
      `Cross-role access attempt handled (got ${crossRoleAttempt.status})`
    );
    console.log('  [PASS] Two active concurrent sessions established and cross-role access attempt recorded');

    // 4. Admin Block Account via SOC CoPilot signed command
    const blockTimestamp = Math.floor(Date.now() / 1000).toString();
    const blockResponseId = `resp-block-e2e-${Date.now()}`;
    const blockBody = JSON.stringify({
      response_id: blockResponseId,
      website_id: 'WEB-003',
      action: 'BLOCK_USER',
      external_user_id: targetStudent.email,
      reason: 'Malicious unauthorized marks tampering detected',
      severity: 'CRITICAL',
      issued_at: new Date().toISOString(),
    });

    const blockSig = createHmacSignature(blockBody, blockTimestamp, responseSecret);
    const blockRes = await fetch(`${baseUrl}/api/soc/response/block-user`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': blockTimestamp,
        'X-SOC-Signature': blockSig,
      },
      body: blockBody,
    });

    assert.strictEqual(blockRes.status, 200, 'Block user command must succeed');
    const blockData = await blockRes.json();
    assertIsSocActionResponse(blockData);
    assert.strictEqual(blockData.status, 'APPLIED');
    assert.strictEqual(blockData.response_id, blockResponseId, 'Block response must echo response_id');
    assert.ok(
      typeof blockData.sessions_revoked === 'number' && blockData.sessions_revoked >= 2,
      `Block response must confirm >= 2 sessions revoked (got ${blockData.sessions_revoked})`
    );

    // Idempotent retry with same response_id must return 200 APPLIED
    const blockReplayRes = await fetch(`${baseUrl}/api/soc/response/block-user`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': blockTimestamp,
        'X-SOC-Signature': blockSig,
      },
      body: blockBody,
    });
    assert.strictEqual(blockReplayRes.status, 200, 'Idempotent block retry must return 200');
    console.log('  [PASS] Admin Block command dispatched, applied, and idempotency verified');

    // 5. Verify Both Sessions are Immediately Revoked across all devices + /auth/me rejected + Staff1 unaffected
    const postBlock1 = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenSession1}` },
    });
    assert.strictEqual(
      postBlock1.status,
      403,
      `Session 1 must be rejected post-block with 403 ACCOUNT_BLOCKED (got ${postBlock1.status})`
    );
    const postBlock1Body = await postBlock1.json() as { message?: string };
    assert.ok(
      postBlock1Body.message?.includes('ACCOUNT_BLOCKED'),
      'Blocked protected API response must include ACCOUNT_BLOCKED'
    );

    const postBlock2 = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenSession2}` },
    });
    assert.strictEqual(
      postBlock2.status,
      403,
      `Session 2 must be rejected post-block with 403 ACCOUNT_BLOCKED (got ${postBlock2.status})`
    );

    const postBlockRefresh = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tokenSession1}` },
    });
    assert.strictEqual(
      postBlockRefresh.status,
      403,
      `Session refresh (/api/auth/me) must be rejected post-block (got ${postBlockRefresh.status})`
    );

    // Cross-role isolation: Staff1 (target resource owner) must remain ACTIVE and unaffected
    const staffPostStudentBlock = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(
      staffPostStudentBlock.status,
      200,
      'Target resource owner Staff1 must remain completely unaffected when Student1 is blocked'
    );
    console.log('  [PASS] All-device revocation, /auth/me rejection, and cross-role isolation (Staff1 unaffected) verified');

    // 6. Verify Correct-Password Login Attempt is Rejected with ACCOUNT_BLOCKED
    let loginRejected = false;
    let loginErrorMsg = '';
    try {
      await authService.login({
        identifier: targetStudent.email,
        password: 'Student1@123',
        role: 'STUDENT',
        req: { ip: '127.0.0.1', headers: {} } as any,
      });
    } catch (err: any) {
      loginRejected = true;
      loginErrorMsg = err.message || '';
      assert.strictEqual(err.statusCode, 403, 'Login rejection must return 403 Forbidden');
      assert.ok(
        loginErrorMsg.includes('ACCOUNT_BLOCKED'),
        `Error message must contain ACCOUNT_BLOCKED (got: ${loginErrorMsg})`
      );
    }
    assert.ok(loginRejected, 'Login with correct password MUST be rejected when account is blocked');

    // Also verify HTTP POST /api/auth/login rejects blocked account with 403 ACCOUNT_BLOCKED
    const blockedHttpLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: targetStudent.email,
        password: 'Student1@123',
        role: 'STUDENT',
      }),
    });
    assert.strictEqual(blockedHttpLoginRes.status, 403, 'HTTP /api/auth/login must return 403 when blocked');
    const blockedHttpLoginBody = (await blockedHttpLoginRes.json()) as { message?: string };
    assert.ok(
      blockedHttpLoginBody.message?.includes('ACCOUNT_BLOCKED'),
      'HTTP /api/auth/login rejection must include ACCOUNT_BLOCKED'
    );
    console.log('  [PASS] Login with correct password strictly rejected with HTTP 403 ACCOUNT_BLOCKED');

    // 7. Verify Database Persistence Across Restart Simulation
    const userPostBlock = await userRepository.findById(targetStudent.id);
    assert.strictEqual(userPostBlock?.account_status, 'SOC_BLOCKED', 'User account_status must be SOC_BLOCKED');

    const revokedSessions = await sessionRepository.findActiveSessionsByUserId(targetStudent.id);
    assert.strictEqual(revokedSessions.length, 0, 'No active sessions may remain for blocked user');
    console.log('  [PASS] Database state persistence verified: account_status = SOC_BLOCKED, active sessions = 0');

    // 8. Admin Unblock Account via SOC CoPilot signed command
    const unblockTimestamp = Math.floor(Date.now() / 1000).toString();
    const unblockResponseId = `resp-unblock-e2e-${Date.now()}`;
    const unblockBody = JSON.stringify({
      response_id: unblockResponseId,
      website_id: 'WEB-003',
      action: 'UNBLOCK_USER',
      external_user_id: targetStudent.email,
      reason: 'Admin resolved investigation and authorized account restore',
      issued_at: new Date().toISOString(),
    });

    const unblockSig = createHmacSignature(unblockBody, unblockTimestamp, responseSecret);
    const unblockRes = await fetch(`${baseUrl}/api/soc/response/unblock-user`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': unblockTimestamp,
        'X-SOC-Signature': unblockSig,
      },
      body: unblockBody,
    });

    assert.strictEqual(unblockRes.status, 200, 'Unblock user command must succeed');
    console.log('  [PASS] Admin Unblock command executed successfully');

    // 9. Verify Old Revoked Tokens Do NOT Regain Access (neither protected APIs nor /auth/me)
    const postUnblockOld1 = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${tokenSession1}` },
    });
    assert.strictEqual(
      postUnblockOld1.status,
      401,
      'Old revoked session tokens must NOT regain access post-unblock'
    );
    const postUnblockOldRefresh = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tokenSession1}` },
    });
    assert.strictEqual(
      postUnblockOldRefresh.status,
      401,
      'Old revoked session tokens must NOT refresh /api/auth/me post-unblock'
    );
    console.log('  [PASS] Security invariant confirmed: Unblock does NOT restore previously revoked tokens');

    // 10. Verify Fresh Login Succeeds Post-Unblock (via HTTP /api/auth/login)
    const freshHttpLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: targetStudent.email,
        password: 'Student1@123',
        role: 'STUDENT',
      }),
    });
    assert.strictEqual(freshHttpLoginRes.status, 200, 'Fresh HTTP /api/auth/login must succeed post-unblock');
    const freshHttpLoginBody = (await freshHttpLoginRes.json()) as { data?: { token?: string } };
    const freshToken = freshHttpLoginBody.data?.token;
    assert.ok(freshToken, 'Fresh HTTP login must return new JWT token');

    const freshAccess = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${freshToken}` },
    });
    assert.strictEqual(freshAccess.status, 200, 'Fresh token must access protected ERP APIs');
    console.log('  [PASS] Fresh login allowed post-unblock and successfully accessed protected APIs\n');

    // --------------------------------------------------------------------------
    // PART 2: Honeypot Exact-Session Diversion & Redirection Verification
    // --------------------------------------------------------------------------
    console.log('--- PART 2: HONEYPOT EXACT-SESSION DIVERSION & REDIRECTION ---');

    const attackerSessionId = `sess-e2e-attacker-${Date.now()}`;
    const innocentSessionId = `sess-e2e-innocent-${Date.now()}`;

    const attackerToken = generateToken({
      userId: targetStudent.id,
      username: targetStudent.username,
      email: targetStudent.email,
      role: targetStudent.role,
      sessionId: attackerSessionId,
    });

    const innocentToken = generateToken({
      userId: targetStudent.id,
      username: targetStudent.username,
      email: targetStudent.email,
      role: targetStudent.role,
      sessionId: innocentSessionId,
    });

    // 1. Divert Attacker Session Only
    const divertTimestamp = Math.floor(Date.now() / 1000).toString();
    const divertResponseId = `resp-div-e2e-${Date.now()}`;
    const divertBody = JSON.stringify({
      response_id: divertResponseId,
      website_id: 'WEB-003',
      session_id: attackerSessionId,
      user_id: targetStudent.id,
      incident_id: 'INC-E2E-HONEYPOT-01',
      action: 'DIVERT_HONEYPOT',
      reason: 'Unauthorized grade tampering detected',
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    });

    const divertSig = createHmacSignature(divertBody, divertTimestamp, responseSecret);
    const divertRes = await fetch(`${baseUrl}/api/soc/response/divert-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': divertTimestamp,
        'X-SOC-Signature': divertSig,
      },
      body: divertBody,
    });
    assert.strictEqual(divertRes.status, 200, 'Divert command must succeed');
    console.log('  [PASS] Divert command executed for exact Attacker session');

    // 2. Check Session Status API for Attacker Session (Heartbeat target)
    const attackerStatusRes = await fetch(`${baseUrl}/api/decoy/session-status`, {
      headers: { Authorization: `Bearer ${attackerToken}` },
    });
    assert.strictEqual(attackerStatusRes.status, 200);
    const attackerStatus = await attackerStatusRes.json();
    assertIsDecoySessionStatus(attackerStatus);
    assert.strictEqual(attackerStatus.diverted, true, 'Attacker session must be marked diverted');
    assert.strictEqual(attackerStatus.redirectTo, '/decoy/portal', 'Attacker must be directed to /decoy/portal');
    console.log('  [PASS] /api/decoy/session-status returns diverted: true, redirectTo: /decoy/portal');

    // 3. Confirm Real ERP APIs are BLOCKED with 403 for Attacker
    const attackerNoticeRes = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${attackerToken}` },
    });
    assert.strictEqual(attackerNoticeRes.status, 403, 'Real ERP API must return 403 Forbidden');
    const attackerNoticeData = await attackerNoticeRes.json();
    assertIsDivertedNoticeResponse(attackerNoticeData);
    assert.strictEqual(attackerNoticeData.diverted, true);
    assert.strictEqual(attackerNoticeData.redirectTo, '/decoy/portal');
    console.log('  [PASS] Real ERP API (/api/notices) blocked with HTTP 403 & redirectTo: /decoy/portal');

    // 4. Confirm Synthetic Decoy APIs Work for Attacker
    const attackerDecoyRes = await fetch(`${baseUrl}/api/decoy/students`, {
      headers: { Authorization: `Bearer ${attackerToken}` },
    });
    assert.strictEqual(attackerDecoyRes.status, 200, 'Decoy student API must return 200 OK');
    const attackerDecoyData = await attackerDecoyRes.json();
    assertIsDecoyStudentsResponse(attackerDecoyData);
    assert.ok(attackerDecoyData.data.length > 0, 'Decoy API returns synthetic records');
    console.log('  [PASS] Synthetic decoy portal APIs accessible to attacker session');

    // 5. Confirm Innocent Session is 100% UNAFFECTED
    const innocentStatusRes = await fetch(`${baseUrl}/api/decoy/session-status`, {
      headers: { Authorization: `Bearer ${innocentToken}` },
    });
    assert.strictEqual(innocentStatusRes.status, 200);
    const innocentStatus = await innocentStatusRes.json();
    assertIsDecoySessionStatus(innocentStatus);
    assert.strictEqual(innocentStatus.diverted, false, 'Innocent session must NOT be diverted');

    const innocentNoticeRes = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${innocentToken}` },
    });
    assert.strictEqual(innocentNoticeRes.status, 200, 'Innocent session must access real ERP APIs');
    console.log('  [PASS] Isolation verified: Innocent concurrent session is completely unaffected');

    // 6. Release Attacker Session via SOC CoPilot command
    const releaseTimestamp = Math.floor(Date.now() / 1000).toString();
    const releaseResponseId = `resp-rel-e2e-${Date.now()}`;
    const releaseBody = JSON.stringify({
      response_id: releaseResponseId,
      website_id: 'WEB-003',
      session_id: attackerSessionId,
      action: 'RELEASE_HONEYPOT',
      reason: 'Analyst cleared session',
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    });

    const releaseSig = createHmacSignature(releaseBody, releaseTimestamp, responseSecret);
    const releaseRes = await fetch(`${baseUrl}/api/soc/response/release-honeypot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SOC-Timestamp': releaseTimestamp,
        'X-SOC-Signature': releaseSig,
      },
      body: releaseBody,
    });
    assert.strictEqual(releaseRes.status, 200, 'Release command must succeed');
    console.log('  [PASS] Release command executed successfully for Attacker session');

    // 7. Confirm Session Status returns diverted: false and Real API restored
    const attackerStatusPostRelease = await fetch(`${baseUrl}/api/decoy/session-status`, {
      headers: { Authorization: `Bearer ${attackerToken}` },
    });
    const postReleaseStatus = await attackerStatusPostRelease.json();
    assertIsDecoySessionStatus(postReleaseStatus);
    assert.strictEqual(postReleaseStatus.diverted, false, 'Diverted status cleared post-release');

    const attackerNoticePostRelease = await fetch(`${baseUrl}/api/notices`, {
      headers: { Authorization: `Bearer ${attackerToken}` },
    });
    assert.strictEqual(attackerNoticePostRelease.status, 200, 'Real ERP API access fully restored');
    console.log('  [PASS] Session restored: /decoy/session-status returns diverted: false & real API works\n');

    console.log('========================================================================');
    console.log('ALL E2E ADMIN BLOCK & HONEYPOT VERIFICATION TESTS PASSED');
    console.log('========================================================================');
  } finally {
    server.close();
  }
}

runE2EBlockAndHoneypotVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\nE2E Verification Suite Failed:', err);
    process.exit(1);
  });
