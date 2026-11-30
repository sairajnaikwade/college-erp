-- ============================================================================
-- Phase 4.13 Rollback: SOC CoPilot Honeypot Diversion & Decoy Integration
-- ============================================================================

DROP INDEX IF EXISTS idx_sessions_is_diverted;
ALTER TABLE sessions DROP COLUMN IF EXISTS diversion_response_id;
ALTER TABLE sessions DROP COLUMN IF EXISTS diversion_incident_id;
ALTER TABLE sessions DROP COLUMN IF EXISTS is_diverted;

DROP INDEX IF EXISTS idx_session_diversions_incident;
DROP INDEX IF EXISTS idx_session_diversions_response;
DROP INDEX IF EXISTS idx_session_diversions_user;
DROP INDEX IF EXISTS idx_session_diversions_lookup;

DROP TABLE IF EXISTS session_diversions;
