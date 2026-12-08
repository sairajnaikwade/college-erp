import crypto from 'crypto';
import assert from 'assert';
import { env } from '../config/environment';

const STAGING_API_URL = (
  process.env.STAGING_API_URL || 'https://college-erp-api-staging.onrender.com'
).replace(/\/+$/, '');

function createHmacSignature(rawBody: string, timestamp: string, secret: string): string {
  const canonicalMessage = `${timestamp}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(canonicalMessage, 'utf8').digest('hex');
}

async function sendSignedSocCommand(
  endpointPath: string,
  payload: Record<string, unknown>,
  responseSecret: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const rawBody = JSON.stringify(payload);
  const signature = createHmacSignature(rawBody, timestamp, responseSecret);

  const res = await fetch(`${STAGING_API_URL}${endpointPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-SOC-Timestamp': timestamp,
      'X-SOC-Signature': signature,
    },
    body: rawBody,
  });

  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

async function loginStagingStudent(
  identifier: string,
  password: string,
  stagingKey: string
): Promise<{ token: string; sessionId: string }> {
  const res = await fetch(`${STAGING_API_URL}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Staging-Access-Key': stagingKey,
    },
    body: JSON.stringify({ identifier, password, role: 'STUDENT' }),
  });

  assert.strictEqual(res.status, 200, `Staging login failed with HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: { token?: string; session?: { id?: string } };
  };
  const token = json.data?.token;
  const sessionId = json.data?.session?.id;
  assert.ok(token && sessionId, 'Login response must include token and session.id');
  return { token, sessionId };
}

async function runStagingHoneypotVerification(): Promise<void> {
  const responseSecret = process.env.SOC_RESPONSE_SECRET || env.socResponseSecret;
  assert.ok(responseSecret, 'SOC_RESPONSE_SECRET must be configured');

  const websiteId = process.env.SOC_COPILOT_WEBSITE_ID || env.socCopilotWebsiteId || 'WEB-003';
  const normalSessionId = (process.env.NORMAL_SESSION_ID || '').trim();
  const incognitoSessionId = (process.env.INCOGNITO_SESSION_ID || '').trim();
  const stagingKey = (process.env.STAGING_ACCESS_SECRET || env.stagingAccessSecret || '').trim();

  console.log('========================================================================');
  console.log('Staging Exact-Session Honeypot Diversion & Release Verification');
  console.log(`Target: ${STAGING_API_URL} (${websiteId})`);
  console.log('========================================================================\n');

  // Mode A: Exact browser session IDs supplied by operator
  if (normalSessionId) {
    console.log(`Mode: Exact browser session ID (${normalSessionId})`);
    if (incognitoSessionId) {
      assert.notStrictEqual(
        normalSessionId,
        incognitoSessionId,
        'Normal Chrome and Incognito session IDs must be distinct'
      );
      console.log(`Incognito session ID (must remain unaffected): ${incognitoSessionId}`);
    }

    const divertResp = await sendSignedSocCommand(
      '/api/soc/response/divert-honeypot',
      {
        response_id: `resp-stg-div-${Date.now()}`,
        website_id: websiteId,
        action: 'DIVERT_HONEYPOT',
        session_id: normalSessionId,
        user_id: 'student1@college.edu',
        incident_id: `INC-STG-VERIFY-${Date.now()}`,
        reason: 'Staging exact-session honeypot verification',
        severity: 'HIGH',
        expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
      },
      responseSecret
    );
    assert.strictEqual(divertResp.status, 200, `Divert failed: ${JSON.stringify(divertResp.body)}`);
    assert.strictEqual(divertResp.body.status, 'APPLIED');
    console.log('[PASS] Diverted Normal Chrome session only -> status: APPLIED');

    const holdSeconds = Number(process.env.HOLD_SECONDS || '10');
    console.log(`Waiting ${holdSeconds}s so browser redirect to /decoy/portal can be observed...`);
    await new Promise((r) => setTimeout(r, holdSeconds * 1000));

    const releaseResp = await sendSignedSocCommand(
      '/api/soc/response/release-honeypot',
      {
        response_id: `resp-stg-rel-${Date.now()}`,
        website_id: websiteId,
        action: 'RELEASE_HONEYPOT',
        session_id: normalSessionId,
        reason: 'Staging verification complete — restoring session',
        expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
      },
      responseSecret
    );
    assert.strictEqual(releaseResp.status, 200, `Release failed: ${JSON.stringify(releaseResp.body)}`);
    assert.strictEqual(releaseResp.body.status, 'APPLIED');
    console.log('[PASS] Released Normal Chrome session -> status: APPLIED');
    return;
  }

  // Mode B: Self-contained two-session staging API verification
  assert.ok(
    stagingKey,
    'Provide NORMAL_SESSION_ID (for live browser test) or STAGING_ACCESS_SECRET (for API login test)'
  );
  const demoPassword = process.env.DEMO_STUDENT_PASSWORD || 'Student1@123';

  const s1 = await loginStagingStudent('student1@college.edu', demoPassword, stagingKey);
  const s2 = await loginStagingStudent('student1@college.edu', demoPassword, stagingKey);
  assert.notStrictEqual(s1.sessionId, s2.sessionId, 'Two logins must produce distinct session IDs');
  console.log(`[PASS] Established two distinct staging sessions: ${s1.sessionId} vs ${s2.sessionId}`);

  const divertResp = await sendSignedSocCommand(
    '/api/soc/response/divert-honeypot',
    {
      response_id: `resp-stg-div-${Date.now()}`,
      website_id: websiteId,
      action: 'DIVERT_HONEYPOT',
      session_id: s1.sessionId,
      user_id: 'student1@college.edu',
      incident_id: `INC-STG-VERIFY-${Date.now()}`,
      reason: 'Staging two-session isolation test',
      severity: 'HIGH',
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    },
    responseSecret
  );
  assert.strictEqual(divertResp.status, 200);
  assert.strictEqual(divertResp.body.status, 'APPLIED');
  console.log('[PASS] Diverted Session 1 only -> status: APPLIED');

  try {
    const s1Notices = await fetch(`${STAGING_API_URL}/api/notices`, {
      headers: {
        Authorization: `Bearer ${s1.token}`,
        'X-Staging-Access-Key': stagingKey,
      },
    });
    assert.strictEqual(s1Notices.status, 403, 'Diverted Session 1 must receive 403 on real ERP API');

    const s2Notices = await fetch(`${STAGING_API_URL}/api/notices`, {
      headers: {
        Authorization: `Bearer ${s2.token}`,
        'X-Staging-Access-Key': stagingKey,
      },
    });
    assert.strictEqual(s2Notices.status, 200, 'Non-diverted Session 2 must remain 200 OK');
    console.log('[PASS] Isolation verified: Session 1 blocked (403), Session 2 unaffected (200)');
  } finally {
    const releaseResp = await sendSignedSocCommand(
      '/api/soc/response/release-honeypot',
      {
        response_id: `resp-stg-rel-${Date.now()}`,
        website_id: websiteId,
        action: 'RELEASE_HONEYPOT',
        session_id: s1.sessionId,
        reason: 'Staging verification cleanup',
        expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
      },
      responseSecret
    );
    assert.strictEqual(releaseResp.status, 200);
    assert.strictEqual(releaseResp.body.status, 'APPLIED');
    console.log('[PASS] Released Session 1 -> status: APPLIED');
  }

  const s1After = await fetch(`${STAGING_API_URL}/api/notices`, {
    headers: {
      Authorization: `Bearer ${s1.token}`,
      'X-Staging-Access-Key': stagingKey,
    },
  });
  assert.strictEqual(s1After.status, 200, 'Released Session 1 must regain 200 OK on real ERP API');
  console.log('[PASS] Session 1 live ERP access restored');
}

runStagingHoneypotVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Staging Honeypot Verification Failed:', err);
    process.exit(1);
  });
