import { describe, expect, it } from 'vitest'
import { OidcDiscoveryUrl } from '../src/deployment-settings.ts'
import { AccessTokenSecret, PublicLinkPassword, SecretBox, SigningKey, UsercontentSignature } from '../src/secrets.ts'

const signingKey = new SigningKey('a-local-signing-key-of-at-least-32-chars')
const usercontentSignature = new UsercontentSignature(signingKey)
const now = 1_800_000_000_000

describe('AccessTokenSecret', () => {
  it('generates distinct prefixed tokens with a stable hash', async () => {
    const firstToken = AccessTokenSecret.generate()
    const secondToken = AccessTokenSecret.generate()

    expect(firstToken).toMatch(/^oa_pat_[A-Za-z0-9_-]{43}$/)
    expect(firstToken).not.toBe(secondToken)
    expect(await AccessTokenSecret.hashOf(firstToken)).toBe(await AccessTokenSecret.hashOf(firstToken))
    expect(await AccessTokenSecret.hashOf(firstToken)).not.toBe(await AccessTokenSecret.hashOf(secondToken))
  })
})

describe('PublicLinkPassword', () => {
  it('verifies the right password and rejects others, with a fresh salt each time', async () => {
    const storedHash = await PublicLinkPassword.hash('workshop-2026')

    expect(await PublicLinkPassword.verify('workshop-2026', storedHash)).toBe(true)
    expect(await PublicLinkPassword.verify('workshop-2025', storedHash)).toBe(false)
    expect(await PublicLinkPassword.hash('workshop-2026')).not.toBe(storedHash)
  })

  it('refuses a hash it does not understand', async () => {
    await expect(PublicLinkPassword.verify('x', 'md5$abc')).rejects.toThrow('unknown format')
  })
})

describe('UsercontentSignature', () => {
  it('accepts a signed path, including relative files under it', async () => {
    const signedPrefix = await usercontentSignature.signedPrefix('artifact-1', 3, now + 60_000)

    expect(await usercontentSignature.verifiedRequest(`${signedPrefix}assets/app.css`, now)).toEqual({ artifactId: 'artifact-1', version: 3, filePath: 'assets/app.css' })
  })

  it('rejects an expired, altered or foreign signature', async () => {
    const signedPrefix = await usercontentSignature.signedPrefix('artifact-1', 3, now + 60_000)
    const otherKeySignature = new UsercontentSignature(new SigningKey('another-signing-key-of-at-least-32-chars'))

    expect(await usercontentSignature.verifiedRequest(`${signedPrefix}index.html`, now + 60_000)).toBeNull()
    expect(await usercontentSignature.verifiedRequest(signedPrefix.replace('/v3/', '/v4/') + 'index.html', now)).toBeNull()
    expect(await usercontentSignature.verifiedRequest(signedPrefix.replace('artifact-1', 'artifact-2') + 'index.html', now)).toBeNull()
    expect(await otherKeySignature.verifiedRequest(`${signedPrefix}index.html`, now)).toBeNull()
    expect(await usercontentSignature.verifiedRequest('/artifact-1/v3/index.html', now)).toBeNull()
  })

  it('refuses a key too short to be secret', () => {
    expect(() => new SigningKey('short')).toThrow('at least 32')
  })
})

describe('SecretBox', () => {
  const key = 'test-auth-secret-material-at-least-32'

  it('encrypts with a fresh IV each time and decrypts back to the original secret', async () => {
    const first = await SecretBox.encrypt('oidc-client-secret-value', key)
    const second = await SecretBox.encrypt('oidc-client-secret-value', key)

    expect(first).toMatch(/^aes-gcm-v1\$/)
    expect(first).not.toBe(second)
    expect(first).not.toContain('oidc-client-secret-value')
    expect(await SecretBox.decrypt(first, key)).toBe('oidc-client-secret-value')
    expect(await SecretBox.decrypt(second, key)).toBe('oidc-client-secret-value')
  })

  it('rejects a wrong key or malformed payload', async () => {
    const sealed = await SecretBox.encrypt('secret', key)

    await expect(SecretBox.decrypt(sealed, 'different-key-material-at-least-32')).rejects.toThrow()
    await expect(SecretBox.decrypt('plain$abc', key)).rejects.toThrow('unknown format')
  })
})

describe('OidcDiscoveryUrl', () => {
  it('appends the well-known suffix when given an issuer URL and keeps an already complete discovery URL', () => {
    expect(OidcDiscoveryUrl.normalize('https://idp.example.com/tenant/v2.0')).toBe('https://idp.example.com/tenant/v2.0/.well-known/openid-configuration')
    expect(OidcDiscoveryUrl.normalize('https://idp.example.com/tenant/v2.0/')).toBe('https://idp.example.com/tenant/v2.0/.well-known/openid-configuration')
    expect(OidcDiscoveryUrl.normalize('https://idp.example.com/.well-known/openid-configuration')).toBe('https://idp.example.com/.well-known/openid-configuration')
    expect(OidcDiscoveryUrl.normalize('http://localhost:9000/issuer')).toBe('http://localhost:9000/issuer/.well-known/openid-configuration')
  })

  it('rejects non-https remote URLs and blank input', () => {
    expect(OidcDiscoveryUrl.normalize('')).toBeNull()
    expect(OidcDiscoveryUrl.normalize('not-a-url')).toBeNull()
    expect(OidcDiscoveryUrl.normalize('http://idp.example.com/issuer')).toBeNull()
  })
})
