import { Request } from 'express';
import { userRepository, UserWithProfile } from '../repositories/user.repository';
import { sessionRepository } from '../repositories/session.repository';
import { ipBlocklistRepository } from '../repositories/ip-blocklist.repository';
import { verifyPassword } from '../utils/password';
import {
  generateToken,
  hashToken,
  generateSessionSecret,
} from '../utils/token';
import { ApiError } from '../utils/api-error';
import { telemetryService } from './telemetry.service';
import { extractClientIp } from '../utils/client-ip';
import { env } from '../config/environment';
import { UserRole } from '../types/security-events';

interface FailedLoginAttempt {
  timestamp: number;
  ip: string;
  identifier: string;
}

const failedLoginHistory: FailedLoginAttempt[] = [];
const BRUTE_FORCE_WINDOW_MS = 30 * 1000; // 30 seconds rolling window
const BRUTE_FORCE_THRESHOLD = 11; // 11 failed attempts within 30s

function recordFailedLoginAndCheckBruteForce(
  req: Request | undefined,
  identifier: string,
  userId?: string,
  userRole?: UserRole
): void {
  const now = Date.now();
  const ip = extractClientIp(req);
  failedLoginHistory.push({ timestamp: now, ip, identifier: identifier.toLowerCase().trim() });

  // Retain records only from the rolling window (30 seconds)
  const cutoff = now - BRUTE_FORCE_WINDOW_MS;
  const recentAttempts = failedLoginHistory.filter(
    (att) => att.timestamp >= cutoff && (att.ip === ip || att.identifier === identifier.toLowerCase().trim())
  );

  if (recentAttempts.length >= BRUTE_FORCE_THRESHOLD) {
    telemetryService.emit({
      eventType: 'BRUTE_FORCE_ATTACK_DETECTED',
      result: 'DENIED',
      req,
      userId: userId || 'anonymous',
      userRole: userRole || 'STUDENT',
      resourceType: 'USER',
      detectionReason: `Brute-force credential stuffing attack detected: ${recentAttempts.length} failed login attempts within 30 seconds for target '${identifier}' from IP ${ip}.`,
      severity: 'CRITICAL',
      action: 'LOGIN',
      operation: 'BRUTE_FORCE_LOGIN_ATTACK',
      isDemo: true,
      metadata: {
        identifier,
        failedAttempts: recentAttempts.length,
        windowSeconds: 30,
        ipAddress: ip,
        threshold: BRUTE_FORCE_THRESHOLD,
        is_demo: true,
      },
    });
  }
}

export interface LoginParams {
  identifier: string;
  password: string;
  role?: string;
  req: Request;
}

export interface LoginResult {
  token: string;
  session: {
    id: string;
    expiresAt: Date;
  };
  user: UserWithProfile;
}

export interface LogoutParams {
  userId: string;
  sessionId: string;
  req: Request;
}

export class AuthService {
  /**
   * Authenticates user, creates active session, issues JWT and records telemetry.
   */
  public async login(params: LoginParams): Promise<LoginResult> {
    const { identifier, password, role, req } = params;

    // 1. IP Blocklist Enforcement Gate
    const clientIp = extractClientIp(req);
    const websiteId = env.socCopilotWebsiteId || 'WEB-003';
    const activeBlock = await ipBlocklistRepository.findActiveBlock(clientIp, websiteId);

    if (activeBlock) {
      telemetryService.emit({
        eventType: 'LOGIN_FAILURE',
        result: 'DENIED',
        req,
        metadata: {
          reason: 'IP_BLOCKED',
          blockedIp: clientIp,
          blockReason: activeBlock.reason,
          expiresAt: activeBlock.expires_at,
          sourceIncidentId: activeBlock.source_incident_id,
          initiator: activeBlock.initiator,
        },
      });
      throw ApiError.forbidden(
        'Access is temporarily restricted due to security policy.'
      );
    }

    if (!identifier || !password) {
      throw ApiError.badRequest('Email/Username and password are required.');
    }

    const user = await userRepository.findByEmailOrUsername(identifier);

    if (!user) {
      telemetryService.emit({
        eventType: 'LOGIN_FAILURE',
        result: 'FAILURE',
        req,
        resourceType: 'USER',
        metadata: { reason: 'USER_NOT_FOUND', identifier },
      });
      recordFailedLoginAndCheckBruteForce(req, identifier);
      throw ApiError.unauthorized('Invalid email/username or password.');
    }

    // Check account status — SOC_BLOCKED must be checked before LOCKED
    if (user.account_status === 'SOC_BLOCKED') {
      telemetryService.emit({
        eventType: 'LOGIN_FAILURE',
        result: 'DENIED',
        req,
        userId: user.id,
        userRole: user.role,
        resourceType: 'USER',
        metadata: { reason: 'ACCOUNT_SOC_BLOCKED', username: user.username },
      });
      throw ApiError.forbidden(
        'ACCOUNT_BLOCKED: Account access has been restricted by the security monitoring system. Please contact an administrator.'
      );
    }

    if (user.account_status === 'LOCKED') {
      telemetryService.emit({
        eventType: 'LOGIN_FAILURE',
        result: 'DENIED',
        req,
        userId: user.id,
        userRole: user.role,
        resourceType: 'USER',
        metadata: { reason: 'ACCOUNT_LOCKED', username: user.username },
      });
      throw ApiError.forbidden(
        'ACCOUNT_BLOCKED: Account is locked due to security policy. Please contact an administrator.'
      );
    }

    if (user.account_status === 'DISABLED') {
      telemetryService.emit({
        eventType: 'LOGIN_FAILURE',
        result: 'DENIED',
        req,
        userId: user.id,
        userRole: user.role,
        resourceType: 'USER',
        metadata: { reason: 'ACCOUNT_DISABLED', username: user.username },
      });
      throw ApiError.forbidden('Account has been deactivated.');
    }

    // Verify password
    const isPasswordValid = await verifyPassword(password, user.password_hash);
    if (!isPasswordValid) {
      telemetryService.emit({
        eventType: 'LOGIN_FAILURE',
        result: 'FAILURE',
        req,
        userId: user.id,
        userRole: user.role,
        resourceType: 'USER',
        metadata: { reason: 'INVALID_PASSWORD', username: user.username },
      });
      recordFailedLoginAndCheckBruteForce(req, identifier, user.id, user.role);
      throw ApiError.unauthorized('Invalid email/username or password.');
    }

    // Verify requested role matches actual database user role (portal-role consistency)
    if (role) {
      const normalizedRequestedRole = role.toUpperCase();
      if (normalizedRequestedRole !== user.role) {
        telemetryService.emit({
          eventType: 'LOGIN_FAILURE',
          result: 'FAILURE',
          req,
          userId: user.id,
          userRole: user.role,
          resourceType: 'USER',
          metadata: {
            reason: 'ROLE_MISMATCH',
            requestedRole: normalizedRequestedRole,
            actualRole: user.role,
            username: user.username,
          },
        });
        recordFailedLoginAndCheckBruteForce(req, identifier, user.id, user.role);
        throw ApiError.unauthorized('Invalid email/username or password.');
      }
    }

    // Update last login
    await userRepository.updateLastLogin(user.id);

    // Create session
    const sessionSecret = generateSessionSecret();
    const tokenHash = hashToken(sessionSecret);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    const ipAddress = clientIp;
    const userAgent = req.headers['user-agent'];

    const session = await sessionRepository.createSession({
      userId: user.id,
      tokenHash,
      ipAddress,
      userAgent,
      expiresAt,
    });

    // Sign JWT with session details
    const token = generateToken({
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      sessionId: session.id,
    });

    // Emit Login Success Event
    telemetryService.emit({
      eventType: 'LOGIN_SUCCESS',
      result: 'SUCCESS',
      req,
      userId: user.id,
      userRole: user.role,
      resourceType: 'SESSION',
      resourceId: session.id,
      metadata: {
        username: user.username,
        email: user.email,
        loginMethod: 'PASSWORD',
      },
    });

    // Demo Mode: Detect multiple concurrent active sessions for demo accounts
    if (env.socVulnerableDemoMode && user.email.startsWith('demo.')) {
      const activeSessions = await sessionRepository.findActiveSessionsByUserId(user.id);
      if (activeSessions.length > 1) {
        telemetryService.emit({
          eventType: 'SUSPICIOUS_SESSION_ACTIVITY',
          result: 'ALLOWED',
          req,
          userId: user.id,
          userRole: user.role,
          targetModule: 'auth',
          resourceType: 'SESSION',
          resourceId: session.id,
          detectionReason: 'DEMO_CONCURRENT_ACTIVE_SESSIONS',
          isDemo: true,
          metadata: {
            active_session_count: activeSessions.length,
            session_ids: activeSessions.map((s) => s.id),
            ip_addresses: [...new Set(activeSessions.map((s) => s.ip_address).filter(Boolean))],
            is_demo: true,
          },
        });
      }
    }

    // Retrieve full profile data
    const userProfile = await userRepository.findWithProfileById(user.id);
    if (!userProfile) {
      throw ApiError.internal('Failed to retrieve user profile.');
    }

    return {
      token,
      session: {
        id: session.id,
        expiresAt: session.expires_at,
      },
      user: userProfile,
    };
  }

  /**
   * Terminates active session and records logout telemetry.
   */
  public async logout(params: LogoutParams): Promise<void> {
    const { userId, sessionId, req } = params;

    if (sessionId) {
      await sessionRepository.revokeSession(sessionId);
    }

    telemetryService.emit({
      eventType: 'LOGOUT',
      result: 'SUCCESS',
      req,
      userId,
      resourceType: 'SESSION',
      resourceId: sessionId,
      metadata: {
        reason: 'USER_INITIATED',
      },
    });
  }

  /**
   * Retrieves profile for current authenticated user.
   */
  public async getMe(userId: string): Promise<UserWithProfile> {
    const userProfile = await userRepository.findWithProfileById(userId);
    if (!userProfile) {
      throw ApiError.notFound('User not found.');
    }
    return userProfile;
  }

  /**
   * Controlled role-change attempt endpoint for privilege escalation demonstration.
   * Always denies unauthorized role changes and emits PRIVILEGE_ESCALATION_ATTEMPT.
   */
  public async attemptRoleChange(params: {
    targetUserId?: string;
    newRole: string;
    req: Request & { user?: { id: string; role: 'STUDENT' | 'STAFF' | 'ADMIN'; email: string } };
  }): Promise<never> {
    const { targetUserId, newRole, req } = params;
    const actor = req.user;
    if (!actor) {
      throw ApiError.unauthorized('Authentication required.');
    }

    const isDemoActor =
      env.socVulnerableDemoMode && actor.email.startsWith('demo.');

    telemetryService.emit({
      eventType: 'PRIVILEGE_ESCALATION_ATTEMPT',
      result: 'DENIED',
      req,
      userId: actor.id,
      userRole: actor.role,
      targetModule: 'auth',
      resourceType: 'USER',
      resourceId: targetUserId || actor.id,
      originalValue: actor.role,
      modifiedValue: newRole,
      detectionReason: 'DEMO_UNAUTHORIZED_ROLE_CHANGE_ATTEMPT',
      isDemo: isDemoActor || undefined,
      metadata: {
        requested_role: newRole,
        target_user_id: targetUserId || actor.id,
        httpStatus: 403,
        ...(isDemoActor ? { is_demo: true } : {}),
      },
    });

    throw ApiError.forbidden('Forbidden: Privilege escalation attempt denied.');
  }
}

export const authService = new AuthService();
