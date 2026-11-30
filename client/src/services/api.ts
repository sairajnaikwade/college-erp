import axios from 'axios';
import type { AxiosInstance, AxiosResponse, AxiosError, InternalAxiosRequestConfig } from 'axios';

/**
 * In-memory active staging key cache (ephemeral, zero disk persistence).
 */
let memoryStagingKey: string | null = null;

/**
 * Retrieve the active staging access key from secure configuration sources:
 * 1. Active in-memory session key
 * 2. Build-time Vite environment variable:
 *    - VITE_STAGING_ACCESS_SECRET / STAGING_ACCESS_SECRET (matches backend configuration)
 *    - VITE_STAGING_ACCESS_KEY / STAGING_ACCESS_KEY
 * 3. Ephemeral tab-isolated sessionStorage: erp_staging_key
 *
 * NOTE: Per security policy, credentials are NEVER stored in localStorage or read from URL query parameters.
 */
export function getStagingAccessKey(): string | null {
  // 1. In-memory active key
  if (memoryStagingKey && memoryStagingKey.trim()) {
    return memoryStagingKey.trim().replace(/^["']|["']$/g, '');
  }

  // 2. Check build-time environment variable (supports both SECRET and KEY naming conventions)
  const envKey = (
    (import.meta.env.VITE_STAGING_ACCESS_SECRET as string | undefined) ||
    (import.meta.env.STAGING_ACCESS_SECRET as string | undefined) ||
    (import.meta.env.VITE_STAGING_ACCESS_KEY as string | undefined) ||
    (import.meta.env.STAGING_ACCESS_KEY as string | undefined)
  );

  if (envKey && envKey.trim()) {
    const cleanKey = envKey.trim().replace(/^["']|["']$/g, '');
    memoryStagingKey = cleanKey;
    try {
      sessionStorage.setItem('erp_staging_key', cleanKey);
    } catch (_e) {}
    return cleanKey;
  }

  // 3. Ephemeral sessionStorage (tab-isolated)
  try {
    const sessionKey = sessionStorage.getItem('erp_staging_key');
    if (sessionKey && sessionKey.trim()) {
      const cleanKey = sessionKey.trim().replace(/^["']|["']$/g, '');
      memoryStagingKey = cleanKey;
      return cleanKey;
    }
  } catch (_e) {}

  return null;
}

/**
 * Explicitly save the staging access key to ephemeral session memory and update defaults.
 * Credentials are stored in memory and tab-isolated sessionStorage only.
 */
export function setStagingAccessKey(key: string): void {
  const cleanKey = key.trim().replace(/^["']|["']$/g, '');
  if (cleanKey) {
    memoryStagingKey = cleanKey;
    try {
      sessionStorage.setItem('erp_staging_key', cleanKey);
    } catch (_e) {}
    if (apiClient?.defaults?.headers?.common) {
      apiClient.defaults.headers.common['X-Staging-Access-Key'] = cleanKey;
    }
  }
}

const apiClient: AxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

// Seed default staging header if key is already available at initialization
const initialStagingKey = getStagingAccessKey();
if (initialStagingKey) {
  apiClient.defaults.headers.common['X-Staging-Access-Key'] = initialStagingKey;
}

// ─── Request Interceptor ─────────────────────────────────
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // 1. Attach JWT Authorization token if present
    const token = sessionStorage.getItem('erp_token');
    if (token) {
      if (config.headers && typeof config.headers.set === 'function') {
        config.headers.set('Authorization', `Bearer ${token}`);
      } else {
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${token}`;
      }
    }

    // 2. Attach Staging Gateway Access Key
    const stagingKey = getStagingAccessKey();
    if (stagingKey) {
      if (config.headers && typeof config.headers.set === 'function') {
        config.headers.set('X-Staging-Access-Key', stagingKey);
      } else {
        config.headers = config.headers || {};
        config.headers['X-Staging-Access-Key'] = stagingKey;
      }
    }

    // Diagnostic logging for staging environments (never logs key value)
    if (import.meta.env.DEV || (typeof window !== 'undefined' && window.location.hostname.includes('staging'))) {
      console.debug(
        `[API Client] ${config.method?.toUpperCase()} ${config.url} | Staging Key Attached: ${Boolean(stagingKey)}`
      );
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// ─── Response Interceptor ────────────────────────────────
apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    // Exact-session Honeypot diversion check on successful response payloads
    if (response.data && response.data.diverted === true) {
      try {
        sessionStorage.setItem('erp_session_diverted', 'true');
      } catch (_e) {}
      if (typeof window !== 'undefined' && window.location.pathname !== '/decoy/portal') {
        window.location.href = response.data.redirectTo || '/decoy/portal';
      }
    }
    return response;
  },
  (error: AxiosError) => {
    if (error.response) {
      const { status, data } = error.response as { status: number; data?: any };

      // Exact-session Honeypot diversion interceptor on 403 Forbidden
      if (status === 403 && (data?.diverted === true || data?.redirectTo === '/decoy/portal')) {
        try {
          sessionStorage.setItem('erp_session_diverted', 'true');
        } catch (_e) {}
        if (typeof window !== 'undefined' && window.location.pathname !== '/decoy/portal') {
          window.location.href = data?.redirectTo || '/decoy/portal';
        }
        return Promise.reject(error);
      }

      if (status === 401) {
        // Clear session credentials on expired or invalid session
        sessionStorage.removeItem('erp_token');
        sessionStorage.removeItem('erp_user');
        sessionStorage.removeItem('erp_session_diverted');
      }

      if (status === 429) {
        console.warn('Rate limited — too many requests');
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
