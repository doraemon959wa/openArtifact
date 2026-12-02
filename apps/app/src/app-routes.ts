import { ArtifactPath, SigningKey, UsercontentSignature } from '@open-artifact/core'
import { ArtifactGate } from './access/artifact-gate.ts'
import { ArtifactPageAddress } from './access/artifact-page-address.ts'
import { operatorMailbox, type AbuseReporting } from './api/abuse-report-api.ts'
import { ApiContext } from './api/api-context.ts'
import { ApiRoutes } from './api/api-routes.ts'
import type { TitleTranslator } from './api/title-translator.ts'
import { Admission } from './auth/admission.ts'
import { DeploymentConfigResolver, type EffectiveDeploymentConfig } from './auth/deployment-config.ts'
import { SignInLimits } from './auth/sign-in-limits.ts'
import type { Mailer } from './auth/mailer.ts'
import { OpenArtifactAuth } from './auth/open-artifact-auth.ts'
import { RequestIdentity } from './auth/request-identity.ts'
import type { AppEnv } from './env.ts'
import { HttpError } from './http-error.ts'
import { fallbackLocaleOf, requestLocaleSignals } from './i18n/resolve-locale.ts'
import { MessagePages } from './pages/message-pages.ts'
import { PageRoutes } from './pages/page-routes.ts'
import type { CardRenderer } from './share/card-renderer.ts'
import { CardRoutes } from './share/card-routes.ts'
import type { Repositories } from '@open-artifact/core'

const VIEWER = new URLPattern({ pathname: '/a/:segment' })
const FULL_VIEW = new URLPattern({ pathname: '/a/:segment/full' })
const UNLOCK = new URLPattern({ pathname: '/a/:segment/unlock' })
const SETTINGS = new URLPattern({ pathname: '/settings{/:section}?' })
const INVITE = new URLPattern({ pathname: '/invite/:inviteCode' })
const PERSONAL_PAGE = new URLPattern({ pathname: '/@:handle' })
const ARTIFACT_CARD = new URLPattern({ pathname: '/a/:segment/card.png' })
const PERSONAL_PAGE_CARD = new URLPattern({ pathname: '/@:handle/card.png' })
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export interface AppDependencies {
  env: AppEnv
  repositories: Repositories
  mailer: Mailer
  titleTranslator: TitleTranslator
  /** Draws the pictures X shows for shared links. */
  cardRenderer: CardRenderer
  mcpUrl: string
}

export class AppRoutes {
  readonly #dependencies: AppDependencies
  readonly #signingKey: SigningKey
  readonly #artifactPages: ArtifactPageAddress
  readonly #signInLimits: SignInLimits
  readonly #abuseReporting: AbuseReporting

  constructor(dependencies: AppDependencies) {
    this.#dependencies = dependencies
    this.#signingKey = new SigningKey(dependencies.env.USERCONTENT_SIGNING_KEY)
    this.#artifactPages = new ArtifactPageAddress(dependencies.env.USERCONTENT_ORIGIN, new UsercontentSignature(this.#signingKey))
    this.#signInLimits = new SignInLimits({ byEmail: dependencies.env.SIGN_IN_EMAIL_RATE_LIMITER, byAddress: dependencies.env.SIGN_IN_ADDRESS_RATE_LIMITER })
    this.#abuseReporting = { mailbox: operatorMailbox(dependencies.env), senderLimiter: dependencies.env.REPORT_RATE_LIMITER, addressKey: this.#signingKey }
  }

  async respond(request: Request): Promise<Response> {
    const { normalizedRequest, requestUrl, upgradedFromHttpProxy } = this.#normalizeProxyProtocol(request)
    if (requestUrl.pathname === '/health') return Response.json({ service: 'open-artifact-app', status: 'ok' })
    const deploymentConfig = await DeploymentConfigResolver.resolve(this.#dependencies.env, this.#dependencies.repositories)
    const context = this.#contextFor(normalizedRequest, requestUrl.origin, deploymentConfig)
    let response: Response
    if (requestUrl.pathname.startsWith('/api/auth/')) {
      response = (await this.#signInLimits.refusalFor(normalizedRequest)) ?? (await context.auth.handle(normalizedRequest))
    } else if (this.#isCrossSiteWrite(normalizedRequest, context)) {
      response = new HttpError(403, 'cross_site_request', 'send this request from the Open Artifact page').toResponse()
    } else if (requestUrl.pathname.startsWith('/api/')) {
      response = await ApiRoutes.respond(normalizedRequest, context)
    } else {
      response = await this.#page(normalizedRequest, requestUrl, context)
    }
    return upgradedFromHttpProxy ? this.#relativizeSameOriginRedirect(response, requestUrl.origin) : response
  }

  // When running behind a TLS-terminating reverse proxy (e.g. nginx -> wrangler dev over HTTP), restore
  // https:// on the request URL as well as any same-host Origin/Referer downgraded by a local HTTP dev proxy.
  #normalizeProxyProtocol(request: Request): { normalizedRequest: Request; requestUrl: URL; upgradedFromHttpProxy: boolean } {
    const requestUrl = new URL(request.url)
    if (requestUrl.protocol === 'http:') {
      const forwardedProto = request.headers.get('X-Forwarded-Proto')?.split(',')[0]?.trim().toLowerCase()
      const configuredOrigin = this.#dependencies.env.APP_ORIGIN
      let matchesConfiguredHttpsHost = false
      if (configuredOrigin) {
        try {
          const configuredUrl = new URL(configuredOrigin)
          matchesConfiguredHttpsHost = configuredUrl.protocol === 'https:' && configuredUrl.hostname === requestUrl.hostname
        } catch {
          // Ignore malformed APP_ORIGIN.
        }
      }
      if (forwardedProto === 'https' || matchesConfiguredHttpsHost) {
        const downgradedOrigin = `http://${requestUrl.host}`
        requestUrl.protocol = 'https:'
        const headers = new Headers(request.headers)
        if (headers.get('Origin') === downgradedOrigin) headers.set('Origin', requestUrl.origin)
        const referer = headers.get('Referer')
        if (referer === downgradedOrigin || referer?.startsWith(`${downgradedOrigin}/`)) {
          headers.set('Referer', `${requestUrl.origin}${referer.slice(downgradedOrigin.length)}`)
        }
        return {
          normalizedRequest: new Request(new Request(requestUrl.toString(), request), { headers }),
          requestUrl,
          upgradedFromHttpProxy: true,
        }
      }
    }
    return { normalizedRequest: request, requestUrl, upgradedFromHttpProxy: false }
  }

  // Local HTTP dev proxies rewrite absolute https:// Location headers back to http://; using relative
  // paths for same-origin redirects keeps the browser on HTTPS.
  #relativizeSameOriginRedirect(response: Response, appOrigin: string): Response {
    const location = response.headers.get('Location')
    if (!location) return response
    try {
      const target = new URL(location)
      if (target.origin !== appOrigin) return response
      const headers = new Headers(response.headers)
      headers.set('Location', `${target.pathname}${target.search}${target.hash}`)
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    } catch {
      return response
    }
  }

  async #page(request: Request, requestUrl: URL, context: ApiContext): Promise<Response> {
    const pageRoutes = new PageRoutes(context, {
      usercontentOrigin: this.#dependencies.env.USERCONTENT_ORIGIN,
      mcpUrl: this.#dependencies.mcpUrl,
      unlockRateLimiter: this.#dependencies.env.UNLOCK_RATE_LIMITER,
    })
    const unlockMatch = UNLOCK.exec(requestUrl)
    const unlockSegment = decodeURIComponent(unlockMatch?.pathname.groups.segment ?? '')
    if (unlockMatch && request.method === 'POST') return pageRoutes.unlock(request, unlockSegment)
    // The unlock address only takes the form; opened directly it leads to the artifact, which asks again.
    if (unlockMatch) return new Response(null, { status: 303, headers: { Location: ArtifactPath.atSegment(unlockSegment) } })
    if (requestUrl.pathname === '/locale' && request.method === 'POST') return pageRoutes.chooseLocale(request)
    if (request.method !== 'GET' && request.method !== 'HEAD') return MessagePages.unknownAddress(await context.messages(), 405)
    if (requestUrl.pathname === '/') return pageRoutes.home(request)
    if (requestUrl.pathname === '/login') return pageRoutes.login(request)
    if (requestUrl.pathname === '/llms.txt') return pageRoutes.llmsTxt()
    const artifactCardMatch = ARTIFACT_CARD.exec(requestUrl)
    if (artifactCardMatch) return new CardRoutes(context, this.#dependencies.cardRenderer).article(request, decodeURIComponent(artifactCardMatch.pathname.groups.segment ?? ''))
    const personalPageCardMatch = PERSONAL_PAGE_CARD.exec(requestUrl)
    if (personalPageCardMatch) return new CardRoutes(context, this.#dependencies.cardRenderer).profile(request, decodeURIComponent(personalPageCardMatch.pathname.groups.handle ?? ''))
    const viewerMatch = VIEWER.exec(requestUrl)
    if (viewerMatch) return pageRoutes.viewer(request, decodeURIComponent(viewerMatch.pathname.groups.segment ?? ''))
    const fullViewMatch = FULL_VIEW.exec(requestUrl)
    if (fullViewMatch) return pageRoutes.fullView(request, decodeURIComponent(fullViewMatch.pathname.groups.segment ?? ''))
    const inviteMatch = INVITE.exec(requestUrl)
    if (inviteMatch) return pageRoutes.invite(request, decodeURIComponent(inviteMatch.pathname.groups.inviteCode ?? ''))
    const personalPageMatch = PERSONAL_PAGE.exec(requestUrl)
    if (personalPageMatch) return pageRoutes.personalPage(request, decodeURIComponent(personalPageMatch.pathname.groups.handle ?? ''))
    const settingsMatch = SETTINGS.exec(requestUrl)
    if (settingsMatch) return pageRoutes.settings(request, settingsMatch.pathname.groups.section)
    return MessagePages.unknownAddress(await context.messages(), 404)
  }

  #contextFor(request: Request, appOrigin: string, deploymentConfig: EffectiveDeploymentConfig): ApiContext {
    const { env, repositories, mailer, titleTranslator } = this.#dependencies
    const admission = new Admission(env.ALLOWED_EMAIL_DOMAINS, repositories, deploymentConfig.defaultWorkspaceId)
    const auth = new OpenArtifactAuth(env, appOrigin, mailer, repositories, admission, deploymentConfig)
    return new ApiContext({
      env,
      deploymentConfig,
      repositories,
      gate: new ArtifactGate(repositories, this.#signingKey, Date.now()),
      requestIdentity: new RequestIdentity(auth, repositories, admission, request, env.INSTANCE_ADMIN_EMAILS),
      mailer,
      auth,
      admission,
      appOrigin,
      artifactPages: this.#artifactPages,
      titleTranslator,
      abuseReporting: this.#abuseReporting,
      sharedDataWriteLimiters: { visitorNetwork: env.SHARED_DATA_WRITE_RATE_LIMITER, person: env.SHARED_DATA_PERSON_RATE_LIMITER },
      localeSignals: { ...requestLocaleSignals(request.headers), fallback: fallbackLocaleOf(env) },
    })
  }

  // A browser sends the session cookie with any request; a write that does not come from our own pages is refused.
  // Requests carrying an API token are not affected, since another site cannot attach one.
  #isCrossSiteWrite(request: Request, context: ApiContext): boolean {
    if (!UNSAFE_METHODS.has(request.method) || context.requestIdentity.usesAccessToken) return false
    return request.headers.get('Origin') !== context.appOrigin
  }
}
