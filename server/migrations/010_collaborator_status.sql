ALTER TABLE document_collaborators
ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

UPDATE document_collaborators
SET status = 'active'
WHERE status IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'document_collaborators_status_check'
  ) THEN
    ALTER TABLE document_collaborators
    ADD CONSTRAINT document_collaborators_status_check CHECK (status IN ('active', 'removed'));
  END IF;
END $$;
