import axios from 'axios';
import type { AxiosInstance, AxiosResponse, AxiosError, InternalAxiosRequestConfig } from 'axios';

export const DIVERSION_STORAGE_KEY = 'erp_session_diverted';

export function isSessionDivertedStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(DIVERSION_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSessionDivertedStorage(diverted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem('erp_honeypot_diverted');
    if (diverted) {
      sessionStorage.setItem(DIVERSION_STORAGE_KEY, 'true');
    } else {
      sessionStorage.removeItem(DIVERSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

type SpaNavigateFn = (to: string, options?: { replace?: boolean }) => void;
let registeredSpaNavigate: SpaNavigateFn | null = null;

export function registerSpaNavigator(fn: SpaNavigateFn): () => void {
  registeredSpaNavigate = fn;
  return () => {
    if (registeredSpaNavigate === fn) {
      registeredSpaNavigate = null;
    }
  };
}

export function navigateSafely(to: string): void {
  if (registeredSpaNavigate) {
    registeredSpaNavigate(to, { replace: true });
  } else if (typeof window !== 'undefined') {
    window.location.replace(to);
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
      setSessionDivertedStorage(true);
      if (typeof window !== 'undefined' && window.location.pathname !== '/decoy/portal') {
        navigateSafely(response.data.redirectTo || '/decoy/portal');
      }
    }
    return response;
  },
  (error: AxiosError) => {
    if (error.response) {
      const { status, data } = error.response as { status: number; data?: any };

      // Exact-session Honeypot diversion interceptor on 403 Forbidden
      if (status === 403 && (data?.diverted === true || data?.redirectTo === '/decoy/portal')) {
        setSessionDivertedStorage(true);
        if (typeof window !== 'undefined' && window.location.pathname !== '/decoy/portal') {
          navigateSafely(data?.redirectTo || '/decoy/portal');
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
          setSessionDivertedStorage(false);
        } catch (_e) {}
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          navigateSafely('/login?error=ACCOUNT_BLOCKED');
        }
        return Promise.reject(error);
      }

      if (status === 401) {
        // Clear session credentials on expired or invalid session
        try {
          sessionStorage.removeItem('erp_token');
          sessionStorage.removeItem('erp_user');
          setSessionDivertedStorage(false);
        } catch (_e) {}
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          navigateSafely('/login?session=expired');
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
