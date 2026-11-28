import { useEffect, useState } from 'react';
import apiClient from '../services/api';

let cachedDemoMode: boolean | null = null;
let pendingCheck: Promise<boolean> | null = null;

export function useDemoMode(): { isDemoMode: boolean; isCheckingDemoMode: boolean } {
  const [isDemoMode, setIsDemoMode] = useState<boolean>(cachedDemoMode === true);
  const [isCheckingDemoMode, setIsCheckingDemoMode] = useState<boolean>(cachedDemoMode === null);

  useEffect(() => {
    if (cachedDemoMode !== null) {
      setIsDemoMode(cachedDemoMode);
      setIsCheckingDemoMode(false);
      return;
    }

    let mounted = true;
    if (!pendingCheck) {
      pendingCheck = apiClient
        .get('/health')
        .then((res) => {
          const val = res.data?.data?.vulnerableDemoMode === true;
          cachedDemoMode = val;
          return val;
        })
        .catch(() => {
          cachedDemoMode = false;
          return false;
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
