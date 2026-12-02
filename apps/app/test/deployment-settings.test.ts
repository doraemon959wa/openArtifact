import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import { APP_ORIGIN, TestApp } from './test-app.ts'

afterEach(async () => {
  await env.DB.prepare('DELETE FROM deployment_settings').run()
})

describe('deployment settings', () => {
  it('allows only instance admins to view or update deployment settings, and blocks API tokens', async () => {
    const app = new TestApp({ allowedEmailDomains: 'example.com', instanceAdminEmails: 'admin@example.com' })
    const adminCookie = await app.signInAlone('admin@example.com')
    const memberCookie = await app.signInAlone('member@example.com')
    const adminToken = await app.createToken(adminCookie)

    const adminRead = await app.json<{ settings: { oidcEnabled: boolean; callbackUrl: string } }>('/api/deployment/settings', { cookie: adminCookie })
    const memberRead = await app.request('/api/deployment/settings', { cookie: memberCookie })
    const memberWrite = await app.request('/api/deployment/settings', { method: 'PUT', cookie: memberCookie, body: { oidcEnabled: false } })
    const tokenRead = await app.request('/api/deployment/settings', { token: adminToken })
    const adminPage = await app.request('/settings/deployment', { cookie: adminCookie })
    const memberPage = await app.request('/settings/deployment', { cookie: memberCookie })

    expect(adminRead.status).toBe(200)
    expect(adminRead.body.settings).toMatchObject({ oidcEnabled: false, callbackUrl: `${APP_ORIGIN}/api/auth/callback/company-sso` })
    expect(memberRead.status).toBe(403)
    expect(memberWrite.status).toBe(403)
    expect(tokenRead.status).toBe(403)
    expect(adminPage.status).toBe(200)
    expect(await adminPage.text()).toContain('id="deployment-settings-form"')
    expect(memberPage.status).toBe(302)
  })

  it('stores OIDC settings with encrypted secret, normalizes issuer URL, enforces SSO-only anti-lockout, and hides email login when disabled', async () => {
    const app = new TestApp({ allowedEmailDomains: 'example.com', instanceAdminEmails: 'operator@example.com' })
    const adminCookie = await app.signInAlone('operator@example.com')

    // Refuses disabling email login when no SSO/OAuth provider is enabled.
    const lockoutAttempt = await app.json<{ code: string; field: string }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: { oidcEnabled: false, disableEmailSignIn: true },
    })
    expect(lockoutAttempt).toMatchObject({ status: 400, body: { code: 'field_invalid', field: 'disableEmailSignIn' } })

    // Saves OIDC issuer URL (auto-appending well-known path) and disables email code sign-in.
    const saved = await app.json<{
      settings: {
        source: string
        oidcEnabled: boolean
        oidcDiscoveryUrl: string
        oidcClientId: string
        hasOidcClientSecret: boolean
        oidcDisplayName: string
        disableEmailSignIn: boolean
      }
    }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        oidcEnabled: true,
        oidcDiscoveryUrl: 'https://idp.example.com/tenant/v2.0',
        oidcClientId: 'client-abc',
        oidcClientSecret: 'super-secret-value',
        oidcDisplayName: 'Enterprise SSO',
        disableEmailSignIn: true,
        defaultWorkspaceId: null,
      },
    })
    expect(saved.status).toBe(200)
    expect(saved.body.settings).toMatchObject({
      source: 'database',
      oidcEnabled: true,
      oidcDiscoveryUrl: 'https://idp.example.com/tenant/v2.0/.well-known/openid-configuration',
      oidcClientId: 'client-abc',
      hasOidcClientSecret: true,
      oidcDisplayName: 'Enterprise SSO',
      disableEmailSignIn: true,
    })
    expect(JSON.stringify(saved.body)).not.toContain('super-secret-value')

    // Stored ciphertext in repository is encrypted (not plaintext).
    const stored = await app.repositories.deploymentSettings.read()
    expect(stored?.oidcClientSecretCiphertext).toMatch(/^aes-gcm-v1\$/)
    expect(stored?.oidcClientSecretCiphertext).not.toContain('super-secret-value')

    // Login page shows SSO button as primary and omits email code form; email send-code endpoint returns 403.
    const loginHtml = await (await app.request('/login')).text()
    expect(loginHtml).toContain('Enterprise SSO')
    expect(loginHtml).toContain('data-provider-id="company-sso"')
    expect(loginHtml).not.toContain('id="email-step"')

    const disabledEmailPost = await app.json<{ code: string }>('/api/auth/sign-in/send-code', {
      method: 'POST',
      body: { email: 'someone@example.com' },
    })
    expect(disabledEmailPost).toMatchObject({ status: 403, body: { code: 'EMAIL_SIGN_IN_DISABLED' } })

    // Re-saving without passing oidcClientSecret keeps the existing secret intact.
    const updatedWithoutSecret = await app.json<{ settings: { hasOidcClientSecret: boolean; oidcDisplayName: string } }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        oidcEnabled: true,
        oidcDiscoveryUrl: 'https://idp.example.com/tenant/v2.0',
        oidcClientId: 'client-abc',
        oidcDisplayName: 'Team SSO',
        disableEmailSignIn: false,
        defaultWorkspaceId: null,
      },
    })
    expect(updatedWithoutSecret.status).toBe(200)
    expect(updatedWithoutSecret.body.settings).toMatchObject({ hasOidcClientSecret: true, oidcDisplayName: 'Team SSO' })
  })

  it('auto-joins new users into the configured default shared workspace and lands them there without re-adding after they leave', async () => {
    const app = new TestApp({ allowedEmailDomains: 'example.com', instanceAdminEmails: 'owner@example.com' })
    const ownerCookie = await app.signInAlone('owner@example.com')
    const ownerMe = await app.json<{ workspace: { workspaceId: string } }>('/api/me', { cookie: ownerCookie })
    const createdTeam = await app.json<{ workspace: { workspaceId: string; name: string } }>('/api/workspaces', {
      method: 'POST',
      cookie: ownerCookie,
      body: { name: 'Engineering' },
    })
    const teamId = createdTeam.body.workspace.workspaceId

    // Rejects personal workspace as default workspace.
    const personalRejected = await app.json<{ code: string; field: string }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: ownerCookie,
      body: { oidcEnabled: false, disableEmailSignIn: false, defaultWorkspaceId: ownerMe.body.workspace.workspaceId },
    })
    expect(personalRejected).toMatchObject({ status: 400, body: { code: 'field_invalid', field: 'defaultWorkspaceId' } })

    // Configures shared workspace as default.
    const configured = await app.request('/api/deployment/settings', {
      method: 'PUT',
      cookie: ownerCookie,
      body: { oidcEnabled: false, disableEmailSignIn: false, defaultWorkspaceId: teamId },
    })
    expect(configured.status).toBe(200)

    // New user signs in directly without an invite link -> joins Engineering as member and lands in it.
    const newcomerCookie = await app.signInAlone('newcomer@example.com')
    const newcomerMe = await app.json<{
      workspace: { workspaceId: string; name: string; role: string }
      workspaces: { workspaceId: string }[]
    }>('/api/me', { cookie: newcomerCookie })

    expect(newcomerMe.body.workspace).toMatchObject({ workspaceId: teamId, name: 'Engineering', role: 'member' })
    expect(newcomerMe.body.workspaces).toHaveLength(2)

    // Leaving Engineering keeps them out on subsequent requests.
    const leaveResponse = await app.request('/api/workspace/leave', { method: 'POST', cookie: newcomerCookie, workspaceId: teamId })
    expect(leaveResponse.status).toBe(200)
    const afterLeave = await app.json<{ workspaces: { workspaceId: string }[] }>('/api/me', { cookie: newcomerCookie })
    expect(afterLeave.body.workspaces.map(workspace => workspace.workspaceId)).not.toContain(teamId)
  })
})

describe('reverse proxy HTTPS handling', () => {
  it('preserves HTTPS redirects, restores downgraded same-host Origin/Referer, and still blocks cross-site writes', async () => {
    const app = new TestApp({ allowedEmailDomains: 'example.com' })

    const redirected = await app.routes.respond(
      new Request('http://app.test/', { headers: { 'X-Forwarded-Proto': 'https' } }),
    )
    expect(redirected.status).toBe(302)
    expect(redirected.headers.get('Location')).toBe('/login?next=%2F')

    const localeForm = new URLSearchParams({ locale: 'en' }).toString()
    const downgradedOriginPost = await app.routes.respond(
      new Request('http://app.test/locale', {
        method: 'POST',
        headers: {
          'X-Forwarded-Proto': 'https',
          Origin: 'http://app.test',
          Referer: 'http://app.test/login',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: localeForm,
      }),
    )
    expect(downgradedOriginPost.status).toBe(303)
    expect(downgradedOriginPost.headers.get('Location')).toBe('/login')
    expect(downgradedOriginPost.headers.get('Set-Cookie')).toContain('Secure')

    const crossSitePost = await app.routes.respond(
      new Request('http://app.test/locale', {
        method: 'POST',
        headers: {
          'X-Forwarded-Proto': 'https',
          Origin: 'https://evil.example',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: localeForm,
      }),
    )
    expect(crossSitePost.status).toBe(403)
  })
})
