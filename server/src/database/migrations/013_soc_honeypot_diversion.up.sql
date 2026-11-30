-- ============================================================================
-- Phase 4.13 SOC CoPilot Honeypot Diversion & Decoy Integration
-- ============================================================================

-- 1. Create session_diversions table for exact-session diversion tracking
CREATE TABLE IF NOT EXISTS session_diversions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id VARCHAR(100) NOT NULL UNIQUE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    website_id VARCHAR(50) NOT NULL DEFAULT 'WEB-003',
    incident_id VARCHAR(100) NOT NULL,
    response_id VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DIVERTED' CHECK (status IN ('DIVERTED', 'RELEASED')),
    reason TEXT,
    severity VARCHAR(20),
    diverted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    released_at TIMESTAMPTZ,
    release_response_id VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for ultra-fast session diversion lookups and audit queries
CREATE INDEX IF NOT EXISTS idx_session_diversions_lookup ON session_diversions(session_id, status);
CREATE INDEX IF NOT EXISTS idx_session_diversions_user ON session_diversions(user_id);
CREATE INDEX IF NOT EXISTS idx_session_diversions_response ON session_diversions(response_id);
CREATE INDEX IF NOT EXISTS idx_session_diversions_incident ON session_diversions(incident_id);

-- 2. Add diversion tracking columns to sessions table if not already present
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS is_diverted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS diversion_incident_id VARCHAR(100);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS diversion_response_id VARCHAR(100);

CREATE INDEX IF NOT EXISTS idx_sessions_is_diverted ON sessions(is_diverted);
