-- ============================================================================
-- Revert Phase 4.11 SOC CoPilot Response Integration
-- ============================================================================

DROP TABLE IF EXISTS soc_response_audit;
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS response_id;
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS external_user_id;
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS previous_status;
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS unblocked_at;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_status_check;
ALTER TABLE users ADD CONSTRAINT users_account_status_check
    CHECK (account_status IN ('ACTIVE', 'DISABLED', 'LOCKED'));
