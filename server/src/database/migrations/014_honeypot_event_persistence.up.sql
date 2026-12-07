-- ============================================================================
-- Phase 4.14 Persistent Honeypot Event Storage & Forwarding State
-- ============================================================================

CREATE TABLE IF NOT EXISTS honeypot_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id VARCHAR(100) NOT NULL UNIQUE,
    session_id VARCHAR(100) NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    incident_id VARCHAR(100),
    website_id VARCHAR(50) NOT NULL DEFAULT 'WEB-003',
    event_type VARCHAR(64) NOT NULL,
    target_module VARCHAR(100),
    action VARCHAR(100),
    resource_id VARCHAR(150),
    payload JSONB NOT NULL,
    soc_forwarded BOOLEAN NOT NULL DEFAULT FALSE,
    soc_forwarded_at TIMESTAMPTZ,
    forward_attempts INTEGER NOT NULL DEFAULT 0,
    last_forward_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_honeypot_events_session ON honeypot_events(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_honeypot_events_incident ON honeypot_events(incident_id);
CREATE INDEX IF NOT EXISTS idx_honeypot_events_pending ON honeypot_events(soc_forwarded, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_honeypot_events_type ON honeypot_events(event_type);
