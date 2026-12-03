-- Optional per-workspace quota overrides; NULL inherits the deployment default.
ALTER TABLE workspaces ADD COLUMN max_active_artifacts INTEGER CHECK (max_active_artifacts IS NULL OR max_active_artifacts >= 1);
ALTER TABLE workspaces ADD COLUMN max_file_bytes INTEGER CHECK (max_file_bytes IS NULL OR max_file_bytes >= 1);
ALTER TABLE workspaces ADD COLUMN max_shared_data_bytes INTEGER CHECK (max_shared_data_bytes IS NULL OR max_shared_data_bytes >= 1);
