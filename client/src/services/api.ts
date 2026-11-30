import axios from 'axios';
import type { AxiosInstance, AxiosResponse, AxiosError, InternalAxiosRequestConfig } from 'axios';

/**
 * Retrieve the active staging access key from available sources:
 * 1. Build-time Vite env: import.meta.env.VITE_STAGING_ACCESS_KEY
 * 2. URL search parameters: ?staging_key=... or ?key=...
 * 3. sessionStorage: erp_staging_key
 * 4. localStorage: erp_staging_key
 */
export function getStagingAccessKey(): string | null {
  // 1. Check URL query parameters (useful for direct shared staging links)
  if (typeof window !== 'undefined' && window.location?.search) {
    const params = new URLSearchParams(window.location.search);
    const urlKey = params.get('staging_key') || params.get('key');
    if (urlKey && urlKey.trim()) {
      const cleanKey = urlKey.trim().replace(/^["']|["']$/g, '');
      try {
        sessionStorage.setItem('erp_staging_key', cleanKey);
        localStorage.setItem('erp_staging_key', cleanKey);
      } catch (_e) {
        // storage disabled or private browsing
      }
      return cleanKey;
    }
  }

  // 2. Check build-time Vite environment variable
  const envKey = import.meta.env.VITE_STAGING_ACCESS_KEY as string | undefined;
  if (envKey && envKey.trim()) {
    const cleanKey = envKey.trim().replace(/^["']|["']$/g, '');
    try {
      sessionStorage.setItem('erp_staging_key', cleanKey);
      localStorage.setItem('erp_staging_key', cleanKey);
    } catch (_e) {}
    return cleanKey;
  }

  // 3. Check sessionStorage
  try {
    const sessionKey = sessionStorage.getItem('erp_staging_key');
    if (sessionKey && sessionKey.trim()) {
      return sessionKey.trim().replace(/^["']|["']$/g, '');
    }
  } catch (_e) {}

  // 4. Check localStorage
  try {
    const localKey = localStorage.getItem('erp_staging_key');
    if (localKey && localKey.trim()) {
      return localKey.trim().replace(/^["']|["']$/g, '');
    }
  } catch (_e) {}

  return null;
}

/**
 * Explicitly save the staging access key to storage and update defaults.
 */
export function setStagingAccessKey(key: string): void {
  const cleanKey = key.trim().replace(/^["']|["']$/g, '');
  if (cleanKey) {
    try {
      sessionStorage.setItem('erp_staging_key', cleanKey);
      localStorage.setItem('erp_staging_key', cleanKey);
    } catch (_e) {}
    apiClient.defaults.headers.common['X-Staging-Access-Key'] = cleanKey;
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
