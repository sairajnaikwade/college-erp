-- ============================================================================
-- Phase 4.11 SOC CoPilot Response Integration: Account Blocking & Audit Trail
-- ============================================================================

-- 1. Extend users account_status CHECK constraint to include 'SOC_BLOCKED'
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_status_check;
ALTER TABLE users ADD CONSTRAINT users_account_status_check
    CHECK (account_status IN ('ACTIVE', 'DISABLED', 'LOCKED', 'SOC_BLOCKED'));

-- 2. Add response tracking fields to account_blocklist if not already present
ALTER TABLE account_blocklist ADD COLUMN IF NOT EXISTS response_id VARCHAR(100);
ALTER TABLE account_blocklist ADD COLUMN IF NOT EXISTS external_user_id VARCHAR(100);
ALTER TABLE account_blocklist ADD COLUMN IF NOT EXISTS previous_status VARCHAR(20) DEFAULT 'ACTIVE';
ALTER TABLE account_blocklist ADD COLUMN IF NOT EXISTS unblocked_at TIMESTAMPTZ;

-- 3. Dedicated SOC Response Audit Table
CREATE TABLE IF NOT EXISTS soc_response_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    response_id VARCHAR(100) NOT NULL UNIQUE,
    website_id VARCHAR(50) NOT NULL,
    action VARCHAR(50) NOT NULL,
    external_user_id VARCHAR(100) NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT,
    severity VARCHAR(20),
    status VARCHAR(20) NOT NULL,
    failure_reason TEXT,
    request_timestamp TIMESTAMPTZ,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for lightning-fast lookup and idempotency verification
CREATE INDEX IF NOT EXISTS idx_soc_response_audit_response_id ON soc_response_audit(response_id);
CREATE INDEX IF NOT EXISTS idx_soc_response_audit_user_id ON soc_response_audit(user_id);
CREATE INDEX IF NOT EXISTS idx_account_blocklist_response_id ON account_blocklist(response_id);
CREATE INDEX IF NOT EXISTS idx_account_blocklist_active_user ON account_blocklist(user_id, status);
