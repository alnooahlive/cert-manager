-- Add message column to acks for server-side SSL event logging
ALTER TABLE acks ADD COLUMN IF NOT EXISTS message TEXT;

-- Index for fast recent-error queries
CREATE INDEX IF NOT EXISTS idx_acks_created_at ON acks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_acks_ok ON acks(ok);