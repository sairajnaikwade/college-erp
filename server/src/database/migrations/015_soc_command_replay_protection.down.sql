-- ============================================================================
-- Rollback Migration 015: Remove Replay Protection Columns & Indexes
-- ============================================================================

DROP INDEX IF EXISTS idx_soc_response_audit_session_id;
DROP INDEX IF EXISTS idx_soc_response_audit_idempotency_unique;
DROP INDEX IF EXISTS idx_soc_response_audit_nonce_unique;

ALTER TABLE soc_response_audit
  DROP COLUMN IF EXISTS expires_at,
  DROP COLUMN IF EXISTS payload_hash,
  DROP COLUMN IF EXISTS session_id,
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS nonce;
