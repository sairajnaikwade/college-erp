import { useEffect, useState } from 'react';
import apiClient from '../services/api';

const getInitialCachedDemoMode = (): boolean => {
  if (typeof window !== 'undefined') {
    try {
      return sessionStorage.getItem('erp_demo_mode') === 'true';
    } catch (_e) {
      return false;
    }
  }
  return false;
};

let cachedDemoMode = getInitialCachedDemoMode();
let pendingCheck: Promise<boolean> | null = null;

export function useDemoMode(): { isDemoMode: boolean; isCheckingDemoMode: boolean } {
  const [isDemoMode, setIsDemoMode] = useState<boolean>(cachedDemoMode);
  const [isCheckingDemoMode, setIsCheckingDemoMode] = useState<boolean>(!cachedDemoMode);

  useEffect(() => {
    let mounted = true;

    if (!pendingCheck) {
      pendingCheck = apiClient
        .get('/health')
        .then((res) => {
          const val = res.data?.data?.vulnerableDemoMode === true;
          cachedDemoMode = val;
          if (typeof window !== 'undefined') {
            try {
              sessionStorage.setItem('erp_demo_mode', val ? 'true' : 'false');
            } catch (_e) {}
          }
          return val;
        })
        .catch(() => cachedDemoMode)
        .finally(() => {
          pendingCheck = null;
        });
    }

    pendingCheck.then((val) => {
      if (mounted) {
        setIsDemoMode(val);
        setIsCheckingDemoMode(false);
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  return { isDemoMode, isCheckingDemoMode };
}
