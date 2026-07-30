-- Add forked_from_commit_id to branches for branch graph visualization
ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS forked_from_commit_id uuid REFERENCES commits(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_branches_forked_from_commit_id ON branches(forked_from_commit_id);
