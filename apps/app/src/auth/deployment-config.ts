import { OidcDiscoveryUrl, SecretBox, type Repositories, type StoredDeploymentSettings, type UserDirectory } from '@open-artifact/core'
import { MAX_PUBLISHES_PER_PERSON_PER_DAY } from '../api/publish-limits.ts'
import type { AppEnv } from '../env.ts'

export type DeploymentConfigSource = 'database' | 'env' | 'none'

export interface EffectiveOidcConfig {
  enabled: boolean
  discoveryUrl: string | null
  clientId: string | null
  clientSecret: string | null
  displayName: string | null
}

/** Resolved runtime deployment settings: database values override environment defaults when saved. */
export interface EffectiveDeploymentConfig {
  source: DeploymentConfigSource
  oidc: EffectiveOidcConfig
  disableEmailSignIn: boolean
  defaultWorkspaceId: string | null
  publishesPerPersonPerDay: number | null
}

export class DeploymentConfigResolver {
  static fromEnv(env: AppEnv): EffectiveDeploymentConfig {
    const discoveryUrl = env.OIDC_DISCOVERY_URL ? OidcDiscoveryUrl.normalize(env.OIDC_DISCOVERY_URL) ?? env.OIDC_DISCOVERY_URL.trim() : null
    const clientId = DeploymentConfigResolver.#clean(env.OIDC_CLIENT_ID)
    const clientSecret = DeploymentConfigResolver.#clean(env.OIDC_CLIENT_SECRET)
    const displayName = DeploymentConfigResolver.#clean(env.OIDC_DISPLAY_NAME)
    const oidcEnabled = Boolean(discoveryUrl && clientId && clientSecret)
    const defaultWorkspaceId = DeploymentConfigResolver.#clean(env.DEFAULT_WORKSPACE_ID)
    const disableEmailSignIn = env.DISABLE_EMAIL_SIGN_IN === 'true'
    const publishesPerPersonPerDay = DeploymentConfigResolver.#positiveInt(env.PUBLISHES_PER_PERSON_PER_DAY, MAX_PUBLISHES_PER_PERSON_PER_DAY)
    const hasEnvConfig = oidcEnabled || disableEmailSignIn || defaultWorkspaceId !== null || publishesPerPersonPerDay !== null
    return {
      source: hasEnvConfig ? 'env' : 'none',
      oidc: { enabled: oidcEnabled, discoveryUrl, clientId, clientSecret, displayName },
      disableEmailSignIn,
      defaultWorkspaceId,
      publishesPerPersonPerDay,
    }
  }

  static async resolve(env: AppEnv, repositories: Pick<Repositories, 'deploymentSettings'>): Promise<EffectiveDeploymentConfig> {
    const stored = await repositories.deploymentSettings.read()
    if (!stored) return DeploymentConfigResolver.fromEnv(env)
    return DeploymentConfigResolver.#fromStored(stored, env)
  }

  static async #fromStored(stored: StoredDeploymentSettings, env: AppEnv): Promise<EffectiveDeploymentConfig> {
    const discoveryUrl = stored.oidcDiscoveryUrl ? OidcDiscoveryUrl.normalize(stored.oidcDiscoveryUrl) ?? stored.oidcDiscoveryUrl : null
    const clientId = DeploymentConfigResolver.#clean(stored.oidcClientId)
    const envClientId = DeploymentConfigResolver.#clean(env.OIDC_CLIENT_ID)
    const envClientSecret = DeploymentConfigResolver.#clean(env.OIDC_CLIENT_SECRET)
    let clientSecret: string | null = null
    if (stored.oidcClientSecretCiphertext) {
      try {
        clientSecret = await SecretBox.decrypt(stored.oidcClientSecretCiphertext, env.BETTER_AUTH_SECRET)
      } catch {
        clientSecret = null
      }
    } else if (clientId && envClientId === clientId && envClientSecret) {
      clientSecret = envClientSecret
    }
    const oidcEnabled = stored.oidcEnabled && Boolean(discoveryUrl && clientId && clientSecret)
    return {
      source: 'database',
      oidc: {
        enabled: oidcEnabled,
        discoveryUrl,
        clientId,
        clientSecret,
        displayName: DeploymentConfigResolver.#clean(stored.oidcDisplayName),
      },
      disableEmailSignIn: stored.disableEmailSignIn,
      defaultWorkspaceId: DeploymentConfigResolver.#clean(stored.defaultWorkspaceId),
      publishesPerPersonPerDay: stored.publishesPerPersonPerDay,
    }
  }

  static #clean(value: string | null | undefined): string | null {
    const trimmed = value?.trim() ?? ''
    return trimmed.length > 0 ? trimmed : null
  }

  static #positiveInt(value: string | null | undefined, max: number): number | null {
    const trimmed = value?.trim() ?? ''
    if (!/^\d+$/.test(trimmed)) return null
    const parsed = Number(trimmed)
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : null
  }
}

/**
 * Who may change deployment-wide settings (OIDC SSO, sign-in methods, default workspace).
 * When INSTANCE_ADMIN_EMAILS is set, only those emails qualify; otherwise the earliest registered account does.
 */
export class InstanceAdmin {
  static async isAdmin(user: { userId: string; email: string }, env: Pick<AppEnv, 'INSTANCE_ADMIN_EMAILS'>, users: UserDirectory): Promise<boolean> {
    const configured = (env.INSTANCE_ADMIN_EMAILS ?? '')
      .split(',')
      .map(address => address.trim().toLowerCase())
      .filter(address => address.length > 0)
    if (configured.length > 0) return configured.includes(user.email.trim().toLowerCase())
    return (await users.firstUserId()) === user.userId
  }
}
