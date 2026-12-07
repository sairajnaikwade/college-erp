import axios from 'axios';
import type { AxiosInstance, AxiosResponse, AxiosError, InternalAxiosRequestConfig } from 'axios';

/**
 * Module-scoped in-memory staging gateway access key.
 * Stored strictly in volatile JavaScript runtime memory.
 * NEVER embedded in build bundles, written to localStorage, sessionStorage, cookies, or URL query parameters.
 */
let memoryStagingKey: string | null = null;

/**
 * Retrieve the active staging gateway access key from JavaScript module memory.
 */
export function getStagingAccessKey(): string | null {
  if (memoryStagingKey && memoryStagingKey.trim()) {
    return memoryStagingKey.trim().replace(/^["']|["']$/g, '');
  }
  return null;
}

/**
 * Save the staging gateway access key in JavaScript module memory for the active browser session.
 * Updates the Axios client defaults and active memory store.
 */
export function setStagingAccessKey(key: string): void {
  const cleanKey = key.trim().replace(/^["']|["']$/g, '');
  if (cleanKey) {
    memoryStagingKey = cleanKey;
    if (apiClient?.defaults?.headers?.common) {
      apiClient.defaults.headers.common['X-Staging-Access-Key'] = cleanKey;
    }
  }
}

/**
 * Clear the in-memory staging access key.
 */
export function clearStagingAccessKey(): void {
  memoryStagingKey = null;
  if (apiClient?.defaults?.headers?.common) {
    delete apiClient.defaults.headers.common['X-Staging-Access-Key'];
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

      // Admin Account Blocking enforcement on 403 Forbidden
      if (
        status === 403 &&
        (typeof data?.message === 'string' && data.message.includes('ACCOUNT_BLOCKED') ||
         typeof data?.error === 'string' && data.error.includes('ACCOUNT_BLOCKED'))
      ) {
        try {
          sessionStorage.removeItem('erp_token');
          sessionStorage.removeItem('erp_user');
          sessionStorage.removeItem('erp_session_diverted');
        } catch (_e) {}
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          window.location.href = '/login?error=ACCOUNT_BLOCKED';
        }
        return Promise.reject(error);
      }

      if (status === 401) {
        // Clear session credentials on expired or invalid session
        try {
          sessionStorage.removeItem('erp_token');
          sessionStorage.removeItem('erp_user');
          sessionStorage.removeItem('erp_session_diverted');
        } catch (_e) {}
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          window.location.replace('/login?session=expired');
        }
      }

      if (status === 429) {
        console.warn('Rate limited — too many requests');
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
