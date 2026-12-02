import { OidcDiscoveryUrl, SecretBox } from '@open-artifact/core'
import { DeploymentConfigResolver, type EffectiveDeploymentConfig } from '../auth/deployment-config.ts'
import { OpenArtifactAuth } from '../auth/open-artifact-auth.ts'
import { HttpError } from '../http-error.ts'
import type { ApiContext } from './api-context.ts'
import { JsonBody } from './json-body.ts'

const MAX_URL_LENGTH = 500
const MAX_CLIENT_ID_LENGTH = 200
const MAX_CLIENT_SECRET_LENGTH = 500
const MAX_DISPLAY_NAME_LENGTH = 60
const MAX_WORKSPACE_ID_LENGTH = 64

export interface DeploymentSettingsView {
  source: EffectiveDeploymentConfig['source']
  oidcEnabled: boolean
  oidcDiscoveryUrl: string | null
  oidcClientId: string | null
  hasOidcClientSecret: boolean
  oidcDisplayName: string | null
  disableEmailSignIn: boolean
  defaultWorkspaceId: string | null
  callbackUrl: string
}

/** Instance-wide settings managed by deployment admins: generic OIDC SSO, sign-in methods, and default workspace. */
export class DeploymentApi {
  readonly #context: ApiContext

  constructor(context: ApiContext) {
    this.#context = context
  }

  async read(): Promise<Response> {
    await this.#context.requireInstanceAdmin('view deployment settings')
    return this.#settingsResponse(this.#context.deploymentConfig)
  }

  async update(request: Request): Promise<Response> {
    const identity = await this.#context.requireInstanceAdmin('update deployment settings')
    const body = await JsonBody.of(request)
    const oidcEnabled = body.boolean('oidcEnabled', false)
    const rawDiscoveryUrl = body.optionalText('oidcDiscoveryUrl', MAX_URL_LENGTH)
    const oidcDiscoveryUrl = rawDiscoveryUrl === null ? null : OidcDiscoveryUrl.normalize(rawDiscoveryUrl)
    if (rawDiscoveryUrl !== null && oidcDiscoveryUrl === null) {
      throw HttpError.fieldInvalid('oidcDiscoveryUrl', 'oidcDiscoveryUrl must be a valid https:// OIDC discovery or issuer URL')
    }
    const oidcClientId = body.optionalText('oidcClientId', MAX_CLIENT_ID_LENGTH)
    const oidcDisplayName = body.optionalText('oidcDisplayName', MAX_DISPLAY_NAME_LENGTH)
    const clearOidcClientSecret = body.boolean('clearOidcClientSecret', false)
    const newClientSecret = body.optionalText('oidcClientSecret', MAX_CLIENT_SECRET_LENGTH)
    const disableEmailSignIn = body.boolean('disableEmailSignIn', false)
    const defaultWorkspaceId = body.optionalText('defaultWorkspaceId', MAX_WORKSPACE_ID_LENGTH)

    const existing = await this.#context.repositories.deploymentSettings.read()
    const envClientId = this.#context.env.OIDC_CLIENT_ID?.trim() ?? ''
    const envClientSecret = this.#context.env.OIDC_CLIENT_SECRET?.trim() ?? ''
    let oidcClientSecretCiphertext: string | null | undefined
    let willHaveSecret: boolean
    if (clearOidcClientSecret) {
      oidcClientSecretCiphertext = null
      willHaveSecret = false
    } else if (newClientSecret !== null) {
      oidcClientSecretCiphertext = await SecretBox.encrypt(newClientSecret, this.#context.env.BETTER_AUTH_SECRET)
      willHaveSecret = true
    } else if (existing?.oidcClientSecretCiphertext) {
      oidcClientSecretCiphertext = undefined
      willHaveSecret = true
    } else if (oidcClientId !== null && envClientId === oidcClientId && envClientSecret.length > 0) {
      oidcClientSecretCiphertext = undefined
      willHaveSecret = true
    } else {
      oidcClientSecretCiphertext = null
      willHaveSecret = false
    }

    if (oidcEnabled) {
      if (oidcDiscoveryUrl === null) throw HttpError.fieldRequired('oidcDiscoveryUrl', MAX_URL_LENGTH)
      if (oidcClientId === null) throw HttpError.fieldRequired('oidcClientId', MAX_CLIENT_ID_LENGTH)
      if (!willHaveSecret) throw HttpError.fieldRequired('oidcClientSecret', MAX_CLIENT_SECRET_LENGTH)
    }

    const hasAnySsoOrOAuth = oidcEnabled || OpenArtifactAuth.hasSocialOAuthConfigured(this.#context.env)
    if (disableEmailSignIn && !hasAnySsoOrOAuth) {
      throw HttpError.fieldInvalid('disableEmailSignIn', 'enable OIDC or OAuth sign-in before disabling email code sign-in')
    }

    if (defaultWorkspaceId !== null) {
      const workspace = await this.#context.repositories.workspaces.findWorkspace(defaultWorkspaceId)
      if (!workspace || workspace.personalOf !== null) {
        throw HttpError.fieldInvalid('defaultWorkspaceId', 'defaultWorkspaceId must name an existing shared workspace')
      }
    }

    await this.#context.repositories.deploymentSettings.save({
      oidcEnabled,
      oidcDiscoveryUrl,
      oidcClientId,
      oidcClientSecretCiphertext,
      oidcDisplayName,
      disableEmailSignIn,
      defaultWorkspaceId,
      updatedAt: Date.now(),
      updatedBy: identity.userId,
    })

    const resolved = await DeploymentConfigResolver.resolve(this.#context.env, this.#context.repositories)
    return this.#settingsResponse(resolved)
  }

  async #settingsResponse(config: EffectiveDeploymentConfig): Promise<Response> {
    const sharedWorkspaces = await this.#context.repositories.workspaces.listShared()
    return Response.json({
      settings: DeploymentApi.viewOf(config, this.#context.appOrigin),
      workspaces: sharedWorkspaces.map(workspace => ({ workspaceId: workspace.workspaceId, name: workspace.name })),
      hasOtherOAuthProviders: OpenArtifactAuth.hasSocialOAuthConfigured(this.#context.env),
    })
  }

  static viewOf(config: EffectiveDeploymentConfig, appOrigin: string): DeploymentSettingsView {
    return {
      source: config.source,
      oidcEnabled: config.oidc.enabled,
      oidcDiscoveryUrl: config.oidc.discoveryUrl,
      oidcClientId: config.oidc.clientId,
      hasOidcClientSecret: config.oidc.clientSecret !== null,
      oidcDisplayName: config.oidc.displayName,
      disableEmailSignIn: config.disableEmailSignIn,
      defaultWorkspaceId: config.defaultWorkspaceId,
      callbackUrl: `${appOrigin}/api/auth/callback/company-sso`,
    }
  }
}
