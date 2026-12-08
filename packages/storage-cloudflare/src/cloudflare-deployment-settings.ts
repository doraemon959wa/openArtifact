import type { DeploymentSettingsRepository, DeploymentSettingsUpdate, StoredDeploymentSettings } from '@open-artifact/core'

interface DeploymentSettingsRow {
  oidc_enabled: number
  oidc_discovery_url: string | null
  oidc_client_id: string | null
  oidc_client_secret_ciphertext: string | null
  oidc_display_name: string | null
  disable_email_sign_in: number
  default_workspace_id: string | null
  publishes_per_person_per_day: number | null
  updated_at: number
  updated_by: string | null
}

const COLUMNS =
  'oidc_enabled, oidc_discovery_url, oidc_client_id, oidc_client_secret_ciphertext, oidc_display_name, disable_email_sign_in, default_workspace_id, publishes_per_person_per_day, updated_at, updated_by'

export class CloudflareDeploymentSettings implements DeploymentSettingsRepository {
  readonly #db: D1Database

  constructor(db: D1Database) {
    this.#db = db
  }

  async read(): Promise<StoredDeploymentSettings | null> {
    const row = await this.#db.prepare(`SELECT ${COLUMNS} FROM deployment_settings WHERE id = 1`).first<DeploymentSettingsRow>()
    return row ? CloudflareDeploymentSettings.#of(row) : null
  }

  async save(update: DeploymentSettingsUpdate): Promise<StoredDeploymentSettings> {
    const keepExistingSecret = update.oidcClientSecretCiphertext === undefined
    const secretValue = keepExistingSecret ? null : update.oidcClientSecretCiphertext
    await this.#db
      .prepare(
        `INSERT INTO deployment_settings (
           id, oidc_enabled, oidc_discovery_url, oidc_client_id, oidc_client_secret_ciphertext,
           oidc_display_name, disable_email_sign_in, default_workspace_id, publishes_per_person_per_day, updated_at, updated_by
         ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
           oidc_enabled = excluded.oidc_enabled,
           oidc_discovery_url = excluded.oidc_discovery_url,
           oidc_client_id = excluded.oidc_client_id,
           oidc_client_secret_ciphertext = CASE WHEN ?11 = 1 THEN deployment_settings.oidc_client_secret_ciphertext ELSE excluded.oidc_client_secret_ciphertext END,
           oidc_display_name = excluded.oidc_display_name,
           disable_email_sign_in = excluded.disable_email_sign_in,
           default_workspace_id = excluded.default_workspace_id,
           publishes_per_person_per_day = excluded.publishes_per_person_per_day,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`,
      )
      .bind(
        update.oidcEnabled ? 1 : 0,
        update.oidcDiscoveryUrl,
        update.oidcClientId,
        secretValue,
        update.oidcDisplayName,
        update.disableEmailSignIn ? 1 : 0,
        update.defaultWorkspaceId,
        update.publishesPerPersonPerDay,
        update.updatedAt,
        update.updatedBy,
        keepExistingSecret ? 1 : 0,
      )
      .run()
    const saved = await this.read()
    if (!saved) throw new Error('deployment_settings row missing after save')
    return saved
  }

  static #of(row: DeploymentSettingsRow): StoredDeploymentSettings {
    return {
      oidcEnabled: row.oidc_enabled === 1,
      oidcDiscoveryUrl: row.oidc_discovery_url,
      oidcClientId: row.oidc_client_id,
      oidcClientSecretCiphertext: row.oidc_client_secret_ciphertext,
      oidcDisplayName: row.oidc_display_name,
      disableEmailSignIn: row.disable_email_sign_in === 1,
      defaultWorkspaceId: row.default_workspace_id,
      publishesPerPersonPerDay: row.publishes_per_person_per_day,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by,
    }
  }
}
