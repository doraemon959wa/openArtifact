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

  it('lets instance admins override the 24-hour per-person publish limit, enforces it immediately, updates llms.txt, and resets to default when cleared', async () => {
    const app = new TestApp({ allowedEmailDomains: 'example.com', instanceAdminEmails: 'admin@example.com' })
    const adminCookie = await app.signInAlone('admin@example.com')
    const publisherCookie = await app.signInAlone('publisher@example.com')
    const publisherMe = await app.json<{ user: { userId: string } }>('/api/me', { cookie: publisherCookie })

    // Rejects invalid publish limit values.
    const invalidZero = await app.json<{ code: string; field: string }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: { oidcEnabled: false, disableEmailSignIn: false, defaultWorkspaceId: null, publishesPerPersonPerDay: 0 },
    })
    const invalidFloat = await app.json<{ code: string; field: string }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: { oidcEnabled: false, disableEmailSignIn: false, defaultWorkspaceId: null, publishesPerPersonPerDay: 300.5 },
    })
    expect(invalidZero).toMatchObject({ status: 400, body: { code: 'field_invalid', field: 'publishesPerPersonPerDay' } })
    expect(invalidFloat).toMatchObject({ status: 400, body: { code: 'field_invalid', field: 'publishesPerPersonPerDay' } })

    // Seed 300 recent publishes so the default limit (300) blocks the next publish.
    await env.DB.prepare(
      `WITH RECURSIVE past(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM past WHERE n < ?1)
       INSERT INTO publish_log (publisher_id, published_at) SELECT ?2, ?3 FROM past`,
    )
      .bind(300, publisherMe.body.user.userId, Date.now() - 60 * 60 * 1000)
      .run()

    const blockedAtDefault = await app.json<{ code: string; error: string }>('/api/artifacts', {
      method: 'POST',
      cookie: publisherCookie,
      body: { title: 'Blocked at 300', files: [{ path: 'index.html', content: '<h1>301</h1>' }] },
    })
    expect(blockedAtDefault.status).toBe(429)
    expect(blockedAtDefault.body.code).toBe('publish_limit_reached')

    // Instance admin raises the per-person 24-hour publish limit to 302.
    const raised = await app.json<{ settings: { publishesPerPersonPerDay: number | null } }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: { oidcEnabled: false, disableEmailSignIn: false, defaultWorkspaceId: null, publishesPerPersonPerDay: 302 },
    })
    expect(raised.status).toBe(200)
    expect(raised.body.settings.publishesPerPersonPerDay).toBe(302)

    // Settings page and llms.txt reflect the configured limit.
    const settingsHtml = await (await app.request('/settings/deployment', { cookie: adminCookie })).text()
    expect(settingsHtml).toContain('id="publishes-per-person-per-day"')
    expect(settingsHtml).toContain('value="302"')
    const llmsTxt = await (await app.request('/llms.txt')).text()
    expect(llmsTxt).toContain('at most 302 times in any 24 hours')

    // Omitting publishesPerPersonPerDay on a subsequent PUT preserves the saved override.
    const preserved = await app.json<{ settings: { publishesPerPersonPerDay: number | null } }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: { oidcEnabled: false, disableEmailSignIn: false, defaultWorkspaceId: null },
    })
    expect(preserved.status).toBe(200)
    expect(preserved.body.settings.publishesPerPersonPerDay).toBe(302)

    // Publisher can now publish up to 302, then gets blocked with the updated limit in the message.
    const publish301 = await app.request('/api/artifacts', {
      method: 'POST',
      cookie: publisherCookie,
      body: { title: 'Allowed 301', files: [{ path: 'index.html', content: '<h1>301</h1>' }] },
    })
    const publish302 = await app.request('/api/artifacts', {
      method: 'POST',
      cookie: publisherCookie,
      body: { title: 'Allowed 302', files: [{ path: 'index.html', content: '<h1>302</h1>' }] },
    })
    const blockedAt302 = await app.json<{ code: string; error: string }>('/api/artifacts', {
      method: 'POST',
      cookie: publisherCookie,
      body: { title: 'Blocked 303', files: [{ path: 'index.html', content: '<h1>303</h1>' }] },
    })
    expect([publish301.status, publish302.status, blockedAt302.status]).toEqual([201, 201, 429])
    expect(blockedAt302.body.code).toBe('publish_limit_reached')
    expect(blockedAt302.body.error).toContain('published 302 times in the last 24 hours')

    // Clearing the field (null) resets back to the built-in default (300).
    const reset = await app.json<{ settings: { publishesPerPersonPerDay: number | null } }>('/api/deployment/settings', {
      method: 'PUT',
      cookie: adminCookie,
      body: { oidcEnabled: false, disableEmailSignIn: false, defaultWorkspaceId: null, publishesPerPersonPerDay: null },
    })
    expect(reset.status).toBe(200)
    expect(reset.body.settings.publishesPerPersonPerDay).toBeNull()
    const llmsReset = await (await app.request('/llms.txt')).text()
    expect(llmsReset).toContain('at most 300 times in any 24 hours')
  })

  it('reads PUBLISHES_PER_PERSON_PER_DAY from env when no database settings exist', async () => {
    const app = new TestApp({
      allowedEmailDomains: 'example.com',
      instanceAdminEmails: 'admin@example.com',
      publishesPerPersonPerDay: '2500',
    })
    const adminCookie = await app.signInAlone('admin@example.com')

    const read = await app.json<{ settings: { source: string; publishesPerPersonPerDay: number | null } }>('/api/deployment/settings', {
      cookie: adminCookie,
    })
    expect(read.status).toBe(200)
    expect(read.body.settings).toMatchObject({ source: 'env', publishesPerPersonPerDay: 2500 })
    const llmsTxt = await (await app.request('/llms.txt')).text()
    expect(llmsTxt).toContain('at most 2500 times in any 24 hours')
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
