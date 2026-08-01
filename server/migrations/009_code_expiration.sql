ALTER TABLE documents
ADD COLUMN IF NOT EXISTS code_expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes');
