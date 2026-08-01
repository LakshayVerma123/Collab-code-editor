ALTER TABLE documents
ADD COLUMN IF NOT EXISTS invite_code text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'documents_invite_code_key'
  ) THEN
    ALTER TABLE documents
    ADD CONSTRAINT documents_invite_code_key UNIQUE (invite_code);
  END IF;
END $$;