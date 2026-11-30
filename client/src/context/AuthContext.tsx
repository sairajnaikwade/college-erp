import React, { createContext, useContext, useState, useEffect } from 'react';
import apiClient from '../services/api';
import type { User, UserRole, ApiResponse, LoginResponseData } from '../types';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (identifier: string, password: string, role?: UserRole) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const savedUser = sessionStorage.getItem('erp_user');
    if (savedUser) {
      try {
        return JSON.parse(savedUser) as User;
      } catch {
        return null;
      }
    }
    return null;
  });

  const [token, setToken] = useState<string | null>(() => {
    return sessionStorage.getItem('erp_token');
  });

  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Helper to enrich user profile with role-scoped endpoints (/api/students/me or /api/staff/me)
  const enrichProfile = async (baseUser: User): Promise<User> => {
    try {
      if (baseUser.role === 'STUDENT') {
        const studentRes = await apiClient.get<ApiResponse<any>>('/students/me');
        if (studentRes.data?.data) {
          return {
            ...baseUser,
            ...studentRes.data.data,
          };
        }
      } else if (baseUser.role === 'STAFF') {
        const staffRes = await apiClient.get<ApiResponse<any>>('/staff/me');
        if (staffRes.data?.data) {
          return {
            ...baseUser,
            ...staffRes.data.data,
          };
        }
      }
    } catch (_err) {
      // If scoped endpoint is temporarily unavailable, gracefully retain baseUser
    }
    return baseUser;
  };

  // Sync user profile on mount if token exists
  const refreshUser = async () => {
    const storedToken = sessionStorage.getItem('erp_token');
    if (!storedToken) {
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const response = await apiClient.get<ApiResponse<User & { isDiverted?: boolean }>>('/auth/me');
      if (response.data && response.data.data) {
        const enriched = await enrichProfile(response.data.data);
        setUser(enriched);
        sessionStorage.setItem('erp_user', JSON.stringify(enriched));

        if (response.data.data.isDiverted) {
          sessionStorage.setItem('erp_session_diverted', 'true');
          if (typeof window !== 'undefined' && window.location.pathname !== '/decoy/portal') {
            window.location.replace('/decoy/portal');
          }
        }
      }
    } catch (_error) {
      // Invalid token or session expired
      setUser(null);
      setToken(null);
      sessionStorage.removeItem('erp_token');
      sessionStorage.removeItem('erp_user');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  // Active Real-Time Honeypot Diversion & Account Block Heartbeat Monitor
  useEffect(() => {
    if (!token) return;

    let isMounted = true;

    const checkSessionState = async () => {
      try {
        const res = await apiClient.get('/decoy/session-status');
        if (!isMounted) return;

        if (res.data && res.data.diverted === true) {
          sessionStorage.setItem('erp_session_diverted', 'true');
          if (typeof window !== 'undefined' && window.location.pathname !== '/decoy/portal') {
            window.location.replace(res.data.redirectTo || '/decoy/portal');
          }
        } else if (res.data && res.data.diverted === false) {
          if (sessionStorage.getItem('erp_session_diverted') === 'true') {
            sessionStorage.removeItem('erp_session_diverted');
            if (typeof window !== 'undefined' && window.location.pathname === '/decoy/portal') {
              const currentRole = user?.role?.toLowerCase() || 'student';
              window.location.replace(`/${currentRole}/dashboard`);
            }
          }
        }
      } catch (err: any) {
        if (!isMounted) return;
        const respData = err?.response?.data;
        const status = err?.response?.status;

        // If diverted 403 returned
        if (respData?.diverted === true || respData?.redirectTo === '/decoy/portal') {
          sessionStorage.setItem('erp_session_diverted', 'true');
          if (typeof window !== 'undefined' && window.location.pathname !== '/decoy/portal') {
            window.location.replace('/decoy/portal');
          }
        } else if (
          status === 403 &&
          (respData?.message?.includes('ACCOUNT_BLOCKED') || respData?.error?.includes('ACCOUNT_BLOCKED'))
        ) {
          // Account was permanently or temporarily blocked by SOC Administrator
          sessionStorage.removeItem('erp_token');
          sessionStorage.removeItem('erp_user');
          sessionStorage.removeItem('erp_session_diverted');
          setToken(null);
          setUser(null);
          if (typeof window !== 'undefined') {
            window.location.replace('/login?error=ACCOUNT_BLOCKED');
          }
        } else if (status === 401) {
          // Revoked or expired session
          sessionStorage.removeItem('erp_token');
          sessionStorage.removeItem('erp_user');
          sessionStorage.removeItem('erp_session_diverted');
          setToken(null);
          setUser(null);
          if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
            window.location.replace('/login?session=expired');
          }
        }
      }
    };

    // Check immediately on auth mount and poll every 2 seconds
    checkSessionState();
    const interval = setInterval(checkSessionState, 2000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [token, user?.role]);

  const login = async (identifier: string, password: string, role?: UserRole): Promise<User> => {
    setIsLoading(true);
    try {
      const response = await apiClient.post<ApiResponse<LoginResponseData>>('/auth/login', {
        identifier,
        password,
        role,
      });

      const { token: receivedToken, user: receivedUser } = response.data.data;

      // Set token in sessionStorage and state so enrichProfile request succeeds
      sessionStorage.setItem('erp_token', receivedToken);
      setToken(receivedToken);

      const enriched = await enrichProfile(receivedUser);

      setUser(enriched);
      sessionStorage.setItem('erp_user', JSON.stringify(enriched));

      return enriched;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      if (token) {
        await apiClient.post('/auth/logout');
      }
    } catch (_err) {
      // Ignore network errors on logout
    } finally {
      setToken(null);
      setUser(null);
      sessionStorage.removeItem('erp_token');
      sessionStorage.removeItem('erp_user');
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        isLoading,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
