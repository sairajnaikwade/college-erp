-- ============================================================================
-- Migration 015: Persistent Replay Protection & Idempotency for SOC Commands
-- ============================================================================

ALTER TABLE soc_response_audit
  ADD COLUMN IF NOT EXISTS nonce VARCHAR(128),
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
  ADD COLUMN IF NOT EXISTS session_id VARCHAR(100),
  ADD COLUMN IF NOT EXISTS payload_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_soc_response_audit_nonce_unique
  ON soc_response_audit(nonce)
  WHERE nonce IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_soc_response_audit_idempotency_unique
  ON soc_response_audit(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_soc_response_audit_session_id
  ON soc_response_audit(session_id)
  WHERE session_id IS NOT NULL;
