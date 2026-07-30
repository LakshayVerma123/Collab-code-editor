-- Add a second parent commit field for merge commits
ALTER TABLE commits
  ADD COLUMN IF NOT EXISTS parent_commit_id_2 uuid REFERENCES commits(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_commits_parent_commit_id_2 ON commits(parent_commit_id_2);
