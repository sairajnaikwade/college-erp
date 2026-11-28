import React from 'react';
import { useDemoMode } from '../hooks/useDemoMode';

/**
 * Displays a small, unobtrusive neutral indicator when
 * SOC_VULNERABLE_DEMO_MODE is active in local development.
 */
export const DemoModeBanner: React.FC = () => {
  const { isDemoMode } = useDemoMode();

  if (!isDemoMode) {
    return null;
  }

  return (
    <div
      aria-label="Local Demo Environment Indicator"
      className="fixed bottom-3 right-3 z-40 px-2.5 py-0.5 rounded-full bg-surface-100/95 text-surface-600 border border-surface-300 text-[11px] font-medium tracking-wide shadow-xs pointer-events-none select-none"
    >
      LOCAL DEMO
    </div>
  );
};
