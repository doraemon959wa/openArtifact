import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { CloudflareDeploymentSettings, CloudflareWorkspaceRepository } from '../src/index.ts'

const settingsRepo = new CloudflareDeploymentSettings(env.DB)
const workspacesRepo = new CloudflareWorkspaceRepository(env.DB)

describe('CloudflareDeploymentSettings', () => {
  it('saves, updates, preserves omitted secret ciphertext, and clears it on request', async () => {
    const initial = await settingsRepo.save({
      oidcEnabled: true,
      oidcDiscoveryUrl: 'https://idp.example.com/v2.0/.well-known/openid-configuration',
      oidcClientId: 'client-1',
      oidcClientSecretCiphertext: 'aes-gcm-v1$iv$cipher1',
      oidcDisplayName: 'SSO',
      disableEmailSignIn: false,
      defaultWorkspaceId: null,
      publishesPerPersonPerDay: 2000,
      updatedAt: 1000,
      updatedBy: 'user-1',
    })
    expect(initial).toMatchObject({
      oidcEnabled: true,
      oidcClientId: 'client-1',
      oidcClientSecretCiphertext: 'aes-gcm-v1$iv$cipher1',
      oidcDisplayName: 'SSO',
      publishesPerPersonPerDay: 2000,
    })

    const keptSecret = await settingsRepo.save({
      oidcEnabled: true,
      oidcDiscoveryUrl: 'https://idp.example.com/v2.0/.well-known/openid-configuration',
      oidcClientId: 'client-1',
      oidcClientSecretCiphertext: undefined,
      oidcDisplayName: 'Updated SSO',
      disableEmailSignIn: true,
      defaultWorkspaceId: null,
      publishesPerPersonPerDay: 5000,
      updatedAt: 2000,
      updatedBy: 'user-1',
    })
    expect(keptSecret.oidcClientSecretCiphertext).toBe('aes-gcm-v1$iv$cipher1')
    expect(keptSecret.oidcDisplayName).toBe('Updated SSO')
    expect(keptSecret.disableEmailSignIn).toBe(true)
    expect(keptSecret.publishesPerPersonPerDay).toBe(5000)

    const cleared = await settingsRepo.save({
      oidcEnabled: false,
      oidcDiscoveryUrl: null,
      oidcClientId: null,
      oidcClientSecretCiphertext: null,
      oidcDisplayName: null,
      disableEmailSignIn: false,
      defaultWorkspaceId: null,
      publishesPerPersonPerDay: null,
      updatedAt: 3000,
      updatedBy: 'user-1',
    })
    expect(cleared.oidcClientSecretCiphertext).toBeNull()
    expect(cleared.oidcEnabled).toBe(false)
    expect(cleared.publishesPerPersonPerDay).toBeNull()
  })

  it('lists only live shared workspaces for default workspace selection', async () => {
    const now = Date.now()
    const personal = await workspacesRepo.ensurePersonal('user-list-shared', 'Personal', now)
    const activeShared = await workspacesRepo.create('Shared Team', 'user-list-shared', now + 1, { max: 10 })
    const deletedShared = await workspacesRepo.create('Archived Team', 'user-list-shared', now + 2, { max: 10 })
    if (!activeShared || !deletedShared) throw new Error('failed to create test workspaces')
    await workspacesRepo.delete(deletedShared.workspace.workspaceId, now + 3)

    const shared = await workspacesRepo.listShared()
    const sharedIds = shared.map(workspace => workspace.workspaceId)

    expect(sharedIds).toContain(activeShared.workspace.workspaceId)
    expect(sharedIds).not.toContain(personal.workspace.workspaceId)
    expect(sharedIds).not.toContain(deletedShared.workspace.workspaceId)
  })
})
