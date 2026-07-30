-- Create commits table for document history snapshots
CREATE TABLE IF NOT EXISTS commits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  parent_commit_id uuid REFERENCES commits(id) ON DELETE SET NULL,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message text NOT NULL,
  commit_type text NOT NULL CHECK (commit_type IN ('manual', 'auto')),
  loro_snapshot bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commits_document_id ON commits(document_id);
CREATE INDEX IF NOT EXISTS idx_commits_author_id ON commits(author_id);
CREATE INDEX IF NOT EXISTS idx_commits_parent_commit_id ON commits(parent_commit_id);
