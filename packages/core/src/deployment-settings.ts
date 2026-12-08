/** Deployment-wide settings persisted in storage, overriding environment defaults when present. */
export interface StoredDeploymentSettings {
  oidcEnabled: boolean
  oidcDiscoveryUrl: string | null
  oidcClientId: string | null
  /** Sealed with SecretBox (AES-256-GCM); null when no secret is stored in the database. */
  oidcClientSecretCiphertext: string | null
  oidcDisplayName: string | null
  disableEmailSignIn: boolean
  defaultWorkspaceId: string | null
  publishesPerPersonPerDay: number | null
  updatedAt: number
  updatedBy: string | null
}

/**
 * Input for saving deployment settings. Passing `oidcClientSecretCiphertext: undefined` keeps the
 * currently stored ciphertext; `null` clears it; a string replaces it.
 */
export interface DeploymentSettingsUpdate {
  oidcEnabled: boolean
  oidcDiscoveryUrl: string | null
  oidcClientId: string | null
  oidcClientSecretCiphertext?: string | null | undefined
  oidcDisplayName: string | null
  disableEmailSignIn: boolean
  defaultWorkspaceId: string | null
  publishesPerPersonPerDay: number | null
  updatedAt: number
  updatedBy: string
}

export interface DeploymentSettingsRepository {
  read(): Promise<StoredDeploymentSettings | null>
  save(update: DeploymentSettingsUpdate): Promise<StoredDeploymentSettings>
}

const WELL_KNOWN_SUFFIX = '/.well-known/openid-configuration'

/** Accepts either a full OIDC discovery document URL or an issuer URL and normalizes it to the discovery endpoint. */
export class OidcDiscoveryUrl {
  static normalize(raw: string): string | null {
    const trimmed = raw.trim()
    if (trimmed.length === 0) return null
    let parsed: URL
    try {
      parsed = new URL(trimmed)
    } catch {
      return null
    }
    const isLocalHttp = parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    if (parsed.protocol !== 'https:' && !isLocalHttp) return null
    if (!parsed.pathname.endsWith(WELL_KNOWN_SUFFIX)) {
      parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}${WELL_KNOWN_SUFFIX}`
    }
    return parsed.toString()
  }
}
