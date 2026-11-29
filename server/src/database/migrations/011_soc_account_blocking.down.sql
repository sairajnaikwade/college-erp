-- ============================================================================
-- Revert Phase 4.11 SOC CoPilot Response Integration (Safe Rollback)
-- ============================================================================

DO $$
DECLARE
    blocked_count INTEGER;
    unresolved_count INTEGER;
BEGIN
    -- 1. Check how many accounts are currently in SOC_BLOCKED status
    SELECT COUNT(*) INTO blocked_count
    FROM users
    WHERE account_status = 'SOC_BLOCKED';

    IF blocked_count > 0 THEN
        -- 2. Verify whether every SOC_BLOCKED account has a verified, eligible
        --    previous_status in account_blocklist ('ACTIVE', 'DISABLED', 'LOCKED').
        --    If any account lacks a verified prior status, ABORT the rollback!
        SELECT COUNT(*) INTO unresolved_count
        FROM users u
        WHERE u.account_status = 'SOC_BLOCKED'
          AND NOT EXISTS (
              SELECT 1 FROM account_blocklist ab
              WHERE ab.user_id = u.id
                AND ab.initiator = 'SOC_COPILOT'
                AND ab.previous_status IN ('ACTIVE', 'DISABLED', 'LOCKED')
          );

        IF unresolved_count > 0 THEN
            RAISE EXCEPTION 'Rollback aborted: % SOC_BLOCKED account(s) lack a verified previous_status in account_blocklist. Reconcile or unblock accounts before reverting migration 011.', unresolved_count;
        END IF;

        -- 3. Safely restore only the verified previous_status from the most recent active block
        --    (Preserving DISABLED and LOCKED accounts as they were originally set).
        UPDATE users u
        SET account_status = (
            SELECT ab.previous_status
            FROM account_blocklist ab
            WHERE ab.user_id = u.id
              AND ab.initiator = 'SOC_COPILOT'
              AND ab.previous_status IN ('ACTIVE', 'DISABLED', 'LOCKED')
            ORDER BY ab.created_at DESC
            LIMIT 1
        ),
        updated_at = NOW()
        WHERE u.account_status = 'SOC_BLOCKED';
    END IF;
END $$;

-- 4. Revert CHECK constraint on users.account_status
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_account_status_check;
ALTER TABLE users ADD CONSTRAINT users_account_status_check
    CHECK (account_status IN ('ACTIVE', 'DISABLED', 'LOCKED'));

-- 5. Drop tracking columns from account_blocklist
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS response_id;
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS external_user_id;
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS previous_status;
ALTER TABLE account_blocklist DROP COLUMN IF EXISTS unblocked_at;

-- 6. Drop dedicated response audit table
DROP TABLE IF EXISTS soc_response_audit;
