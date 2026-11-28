import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useDemoMode } from '../hooks/useDemoMode';

/**
 * Displays a prominent warning banner whenever the backend reports
 * SOC_VULNERABLE_DEMO_MODE is active (development-only testing mode).
 */
export const DemoModeBanner: React.FC = () => {
  const { isDemoMode } = useDemoMode();

  if (!isDemoMode) {
    return null;
  }

  return (
    <div
      role="alert"
      className="sticky top-0 z-50 w-full bg-amber-500 text-slate-950 border-b border-amber-600 px-4 py-1.5 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-sm"
    >
      <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
      <span>
        INTENTIONALLY VULNERABLE TESTING ENVIRONMENT (SOC_VULNERABLE_DEMO_MODE) — DUMMY DATA ONLY — DO NOT USE IN PRODUCTION
      </span>
    </div>
  );
};
