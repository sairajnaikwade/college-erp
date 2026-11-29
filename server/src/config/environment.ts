import dotenv from 'dotenv';
import path from 'path';

// Load .env from candidate paths (handles both local dev, compiled dist, and root executions)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), 'server/.env') });

export interface EnvironmentConfig {
  port: number;
  nodeEnv: string;
  appEnv: string;
  databaseUrl: string;
  clientUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptSaltRounds: number;
  isProduction: boolean;
  isDevelopment: boolean;
  isStaging: boolean;
  isStagingDatabase: boolean;
  stagingAccessSecret: string;
  stagingBasicAuth: string;
  hasStagingAccessGuard: boolean;
  socEnabled: boolean;
  socCopilotUrl: string;
  socCopilotApiKey: string;
  socCopilotSecret: string;
  socResponseSecret: string;
  socCopilotWebsiteId: string;
  socVulnerableDemoMode: boolean;
}

function getEnvVariable(key: string, fallback?: string): string {
  const value = process.env[key] || fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const env: EnvironmentConfig = {
  get port() {
    return parseInt(process.env.PORT || '5000', 10);
  },
  get nodeEnv() {
    return process.env.NODE_ENV || 'development';
  },
  get databaseUrl() {
    return process.env.DATABASE_URL || '';
  },
  get clientUrl() {
    return process.env.CLIENT_URL || 'http://localhost:5173';
  },
  get jwtSecret() {
    return process.env.JWT_SECRET || 'college-erp-development-super-secret-key-2026!#';
  },
  get jwtExpiresIn() {
    return process.env.JWT_EXPIRES_IN || '24h';
  },
  get bcryptSaltRounds() {
    return parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10);
  },

  // SOC CoPilot Integration
  get socEnabled(): boolean {
    const rawVal = process.env.SOC_ENABLED;
    if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
      const val = String(rawVal).trim().toLowerCase();
      if (val === 'false' || val === '0' || val === 'no' || val === 'disabled') {
        return false;
      }
      if (val === 'true' || val === '1' || val === 'yes' || val === 'enabled') {
        return true;
      }
    }
    // If SOC_ENABLED is not explicitly set, auto-enable if URL, API Key, and Secret are present
    return Boolean(this.socCopilotUrl && this.socCopilotApiKey && this.socCopilotSecret);
  },
  get socCopilotUrl(): string {
    return (process.env.SOC_COPILOT_URL || '').trim();
  },
  get socCopilotApiKey(): string {
    return (process.env.SOC_COPILOT_API_KEY || '').trim();
  },
  get socCopilotSecret(): string {
    return (process.env.SOC_COPILOT_SECRET || '').trim();
  },
  get socResponseSecret(): string {
    return (process.env.SOC_RESPONSE_SECRET || process.env.SOC_COPILOT_SECRET || '').trim();
  },
  get socCopilotWebsiteId(): string {
    return (process.env.SOC_COPILOT_WEBSITE_ID || 'WEB-001').trim();
  },
  get appEnv(): string {
    const explicit = process.env.APP_ENV;
    if (explicit) {
      return explicit.trim().toLowerCase();
    }
    return this.isDevelopment ? 'development' : 'production';
  },
  get isStaging(): boolean {
    return this.appEnv === 'staging';
  },
  get isStagingDatabase(): boolean {
    // Production environment never allows staging database mode
    if (this.appEnv === 'production') {
      return false;
    }
    const rawConfirm = process.env.IS_STAGING_DATABASE;
    const isExplicit = rawConfirm !== undefined && String(rawConfirm).trim().toLowerCase() === 'true';
    const dbUrl = (process.env.DATABASE_URL || '').toLowerCase();

    // Guard against accidentally targeting production database
    const prodUrl = (process.env.PROD_DATABASE_URL || '').toLowerCase();
    if (prodUrl && dbUrl === prodUrl) {
      return false;
    }

    const urlIndicatesStaging = dbUrl.includes('staging') || dbUrl.includes('test') || dbUrl.includes('demo');
    return isExplicit || urlIndicatesStaging;
  },
  get stagingAccessSecret(): string {
    return (process.env.STAGING_ACCESS_SECRET || '').trim();
  },
  get stagingBasicAuth(): string {
    return (process.env.STAGING_BASIC_AUTH || '').trim();
  },
  get hasStagingAccessGuard(): boolean {
    const accessSecret = (process.env.STAGING_ACCESS_SECRET || '').trim();
    const cfAud = (process.env.CLOUDFLARE_ACCESS_AUD || '').trim();
    const basicAuth = (process.env.STAGING_BASIC_AUTH || '').trim();
    return Boolean(accessSecret || cfAud || basicAuth);
  },
  get socVulnerableDemoMode(): boolean {
    // 1. Production ALWAYS forces false, regardless of any flags
    if (this.appEnv === 'production') {
      return false;
    }

    const rawVal = process.env.SOC_VULNERABLE_DEMO_MODE;
    if (!rawVal || String(rawVal).trim().toLowerCase() !== 'true') {
      return false;
    }

    // 2. Local development mode
    if (this.isDevelopment && this.appEnv === 'development') {
      return true;
    }

    // 3. Staging mode (runs with NODE_ENV=production, APP_ENV=staging)
    if (this.isStaging) {
      // Must be validated dedicated staging database (fails closed)
      if (!this.isStagingDatabase) {
        return false;
      }
      // Must have staging access restriction configured (fails closed)
      if (!this.hasStagingAccessGuard) {
        return false;
      }
      return true;
    }

    return false;
  },

  get isProduction() {
    return this.nodeEnv === 'production';
  },
  get isDevelopment() {
    return this.nodeEnv === 'development';
  },
};


