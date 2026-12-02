-- Deployment-level authentication and onboarding settings configured from the admin UI.
CREATE TABLE deployment_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  oidc_enabled INTEGER NOT NULL DEFAULT 0,
  oidc_discovery_url TEXT,
  oidc_client_id TEXT,
  oidc_client_secret_ciphertext TEXT,
  oidc_display_name TEXT,
  disable_email_sign_in INTEGER NOT NULL DEFAULT 0,
  default_workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);
