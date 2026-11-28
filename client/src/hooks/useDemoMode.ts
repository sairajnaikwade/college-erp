import { useEffect, useState } from 'react';
import apiClient from '../services/api';

let cachedDemoMode = false;
let pendingCheck: Promise<boolean> | null = null;

export function useDemoMode(): { isDemoMode: boolean; isCheckingDemoMode: boolean } {
  const [isDemoMode, setIsDemoMode] = useState<boolean>(cachedDemoMode);
  const [isCheckingDemoMode, setIsCheckingDemoMode] = useState<boolean>(!cachedDemoMode);

  useEffect(() => {
    if (cachedDemoMode) {
      setIsDemoMode(true);
      setIsCheckingDemoMode(false);
      return;
    }

    let mounted = true;
    setIsCheckingDemoMode(true);

    if (!pendingCheck) {
      pendingCheck = apiClient
        .get('/health')
        .then((res) => {
          const val = res.data?.data?.vulnerableDemoMode === true;
          if (val) {
            cachedDemoMode = true;
          }
          return val;
        })
        .catch(() => false)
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
