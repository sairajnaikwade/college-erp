import React, { useState } from 'react';
import { KeyRound, ShieldAlert, Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { isStagingGatewayError } from '../services/api';

export const StagingUnlockModal: React.FC = () => {
  const { isAuthenticated, stagingGatewayLocked, unlockStagingGateway } = useAuth();
  const [secretInput, setSecretInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isAuthenticated || !stagingGatewayLocked) {
    return null;
  }

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = secretInput.trim();
    if (!trimmed) {
      setErrorMsg('Please enter the staging gateway access secret.');
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await unlockStagingGateway(trimmed);
      setSecretInput('');
    } catch (err: unknown) {
      if (isStagingGatewayError(err)) {
        setErrorMsg('Invalid staging access secret. Please verify and try again.');
      } else {
        setErrorMsg('Unable to verify staging access. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staging-unlock-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-surface-200 shadow-2xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center flex-shrink-0">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <h3 id="staging-unlock-title" className="text-base font-bold text-surface-900">
              Staging Gateway Locked
            </h3>
            <p className="text-xs text-surface-500 mt-1">
              Your authenticated ERP session is preserved. Re-enter the Staging Access Secret to unlock API access in memory.
            </p>
          </div>
        </div>

        <form onSubmit={handleUnlock} className="space-y-3">
          <div className="relative">
            <KeyRound className="w-4 h-4 text-surface-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Enter Staging Access Secret"
              autoFocus
              className="w-full pl-9 pr-3 py-2.5 bg-surface-50 border border-surface-300 rounded-xl text-xs font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>

          {errorMsg && (
            <p className="text-xs font-semibold text-red-600">{errorMsg}</p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Unlock Staging Gateway
          </button>
        </form>
      </div>
    </div>
  );
};
