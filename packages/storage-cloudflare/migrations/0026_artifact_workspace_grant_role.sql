-- Role granted to every member of the artifact's workspace when visibility is workspace or public_link.
ALTER TABLE artifacts ADD COLUMN workspace_grant_role TEXT NOT NULL DEFAULT 'commenter' CHECK (workspace_grant_role IN ('viewer', 'commenter', 'editor'));
