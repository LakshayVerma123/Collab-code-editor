-- Create branches table for document commit branches
CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  name text NOT NULL,
  head_commit_id uuid REFERENCES commits(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT branches_document_name_unique UNIQUE (document_id, name)
);

CREATE INDEX IF NOT EXISTS idx_branches_document_id ON branches(document_id);
CREATE INDEX IF NOT EXISTS idx_branches_head_commit_id ON branches(head_commit_id);
CREATE INDEX IF NOT EXISTS idx_branches_created_by ON branches(created_by);

-- Add branch association to commits
ALTER TABLE commits
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_commits_branch_id ON commits(branch_id);
