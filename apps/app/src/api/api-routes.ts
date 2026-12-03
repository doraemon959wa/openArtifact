import { ArtifactPath } from '@open-artifact/core'
import { HttpError } from '../http-error.ts'
import { AbuseReportApi } from './abuse-report-api.ts'
import type { ApiContext } from './api-context.ts'
import { ArtifactApi } from './artifact-api.ts'
import { CommentApi } from './comment-api.ts'
import { DeploymentApi } from './deployment-api.ts'
import { ProfileApi } from './profile-api.ts'
import { NotificationApi } from './notification-api.ts'
import { InviteApi } from './invite-api.ts'
import { SharedDataApi } from './shared-data-api.ts'
import { SharingApi } from './sharing-api.ts'
import { TokenApi } from './token-api.ts'
import { WorkspaceApi } from './workspace-api.ts'

type RouteParams = Record<string, string | undefined>

interface ApiRoute {
  method: string
  pattern: URLPattern
  respond: (apis: Apis, request: Request, params: RouteParams) => Promise<Response>
  /** A write to the current workspace, which a browser must name; see ApiContext.requireNamedWorkspace. */
  changesCurrentWorkspace: boolean
}

class Apis {
  readonly artifacts: ArtifactApi
  readonly comments: CommentApi
  readonly notifications: NotificationApi
  readonly invites: InviteApi
  readonly sharing: SharingApi
  readonly tokens: TokenApi
  readonly sharedData: SharedDataApi
  readonly workspace: WorkspaceApi
  readonly profile: ProfileApi
  readonly abuseReports: AbuseReportApi
  readonly deployment: DeploymentApi

  constructor(context: ApiContext) {
    this.artifacts = new ArtifactApi(context)
    this.comments = new CommentApi(context)
    this.notifications = new NotificationApi(context)
    this.invites = new InviteApi(context)
    this.sharing = new SharingApi(context)
    this.tokens = new TokenApi(context)
    this.sharedData = new SharedDataApi(context)
    this.workspace = new WorkspaceApi(context)
    this.profile = new ProfileApi(context)
    this.abuseReports = new AbuseReportApi(context)
    this.deployment = new DeploymentApi(context)
  }
}

function route(method: string, pathname: string, respond: ApiRoute['respond']): ApiRoute {
  return { method, pattern: new URLPattern({ pathname }), respond, changesCurrentWorkspace: false }
}

// Switching, creating and restoring workspaces are left out: each names its target itself, or makes a new one.
function workspaceWrite(method: string, pathname: string, respond: ApiRoute['respond']): ApiRoute {
  return { ...route(method, pathname, respond), changesCurrentWorkspace: true }
}

function param(params: RouteParams, name: string): string {
  const value = params[name]
  if (value === undefined) throw new Error(`API route is missing the :${name} parameter`)
  return decodeURIComponent(value)
}

const API_ROUTES: ApiRoute[] = [
  route('GET', '/api/me', apis => apis.workspace.me()),
  route('PATCH', '/api/me', (apis, request) => apis.workspace.rename(request)),
  route('PATCH', '/api/me/profile', (apis, request) => apis.profile.update(request)),
  route('POST', '/api/me/workspace', (apis, request) => apis.workspace.switchWorkspace(request)),
  route('GET', '/api/deployment/settings', apis => apis.deployment.read()),
  route('PUT', '/api/deployment/settings', (apis, request) => apis.deployment.update(request)),
  route('GET', '/api/workspace/members', apis => apis.workspace.members()),
  workspaceWrite('PATCH', '/api/workspace/members/:userId', (apis, request, params) => apis.workspace.changeRole(request, param(params, 'userId'))),
  workspaceWrite('DELETE', '/api/workspace/members/:userId', (apis, _request, params) => apis.workspace.removeMember(param(params, 'userId'))),
  workspaceWrite('PATCH', '/api/workspace', (apis, request) => apis.workspace.updateSettings(request)),
  workspaceWrite('PATCH', '/api/workspace/quotas', (apis, request) => apis.workspace.updateQuotas(request)),
  workspaceWrite('DELETE', '/api/workspace', (apis, request) => apis.workspace.deleteWorkspace(request)),
  workspaceWrite('POST', '/api/workspace/leave', (apis, request) => apis.workspace.leave(request)),
  route('POST', '/api/workspaces', (apis, request) => apis.workspace.create(request)),
  route('GET', '/api/workspaces/deleted', apis => apis.workspace.listRestorable()),
  route('POST', '/api/workspaces/:workspaceId/restore', (apis, request, params) => apis.workspace.restore(request, param(params, 'workspaceId'))),
  route('GET', '/api/workspace/invites', apis => apis.invites.list()),
  workspaceWrite('POST', '/api/workspace/invites/link', (apis, request) => apis.invites.createLink(request)),
  workspaceWrite('POST', '/api/workspace/invites/email', (apis, request) => apis.invites.inviteByEmail(request)),
  workspaceWrite('DELETE', '/api/workspace/invites/:inviteId', (apis, _request, params) => apis.invites.revoke(param(params, 'inviteId'))),
  route('GET', '/api/tokens', apis => apis.tokens.list()),
  workspaceWrite('POST', '/api/tokens', (apis, request) => apis.tokens.create(request)),
  workspaceWrite('DELETE', '/api/tokens/:tokenId', (apis, _request, params) => apis.tokens.revoke(param(params, 'tokenId'))),
  route('GET', '/api/workspace/artifacts', apis => apis.artifacts.listWorkspace()),
  route('GET', '/api/workspace/audit', apis => apis.workspace.audit()),
  route('GET', '/api/artifacts', (apis, request) => apis.artifacts.list(request)),
  workspaceWrite('POST', '/api/artifacts', (apis, request) => apis.artifacts.create(request)),
  route('GET', '/api/artifacts/:artifactId', (apis, request, params) => apis.artifacts.read(request, param(params, 'artifactId'))),
  route('PUT', '/api/artifacts/:artifactId', (apis, request, params) => apis.artifacts.update(request, param(params, 'artifactId'))),
  route('PATCH', '/api/artifacts/:artifactId', (apis, request, params) => apis.artifacts.rename(request, param(params, 'artifactId'))),
  route('DELETE', '/api/artifacts/:artifactId', (apis, request, params) => apis.artifacts.remove(request, param(params, 'artifactId'))),
  route('POST', '/api/artifacts/:artifactId/restore', (apis, request, params) => apis.artifacts.restoreRemoved(request, param(params, 'artifactId'))),
  route('POST', '/api/artifacts/:artifactId/purge', (apis, request, params) => apis.artifacts.purgeRemoved(request, param(params, 'artifactId'))),
  route('GET', '/api/artifacts/:artifactId/versions', (apis, request, params) => apis.artifacts.listVersions(request, param(params, 'artifactId'))),
  route('GET', '/api/artifacts/:artifactId/versions/:version(\\d+)/page', (apis, request, params) =>
    apis.artifacts.versionPage(request, param(params, 'artifactId'), Number(param(params, 'version'))),
  ),
  route('POST', '/api/artifacts/:artifactId/versions/:version(\\d+)/restore', (apis, request, params) =>
    apis.artifacts.restoreVersion(request, param(params, 'artifactId'), Number(param(params, 'version'))),
  ),
  route('GET', '/api/artifacts/:artifactId/comments', (apis, request, params) => apis.comments.list(request, param(params, 'artifactId'))),
  route('POST', '/api/artifacts/:artifactId/comments', (apis, request, params) => apis.comments.add(request, param(params, 'artifactId'))),
  route('GET', '/api/notifications', (apis, request) => apis.notifications.list(request)),
  route('POST', '/api/notifications/read-all', apis => apis.notifications.markAllRead()),
  route('POST', '/api/notifications/:notificationId/read', (apis, _request, params) => apis.notifications.markRead(param(params, 'notificationId'))),
  route('GET', '/api/comments', (apis, request) => apis.comments.listWaitingForMyAgent(request)),
  route('PATCH', '/api/comments/:commentId', (apis, request, params) => apis.comments.setResolved(request, param(params, 'commentId'))),
  route('DELETE', '/api/comments/:commentId', (apis, request, params) => apis.comments.remove(request, param(params, 'commentId'))),
  route('POST', '/api/artifacts/:artifactId/reports', (apis, request, params) => apis.abuseReports.report(request, param(params, 'artifactId'))),
  route('GET', '/api/artifacts/:artifactId/sharing', (apis, request, params) => apis.sharing.read(request, param(params, 'artifactId'))),
  route('PUT', '/api/artifacts/:artifactId/sharing', (apis, request, params) => apis.sharing.update(request, param(params, 'artifactId'))),
  route('POST', '/api/artifacts/:artifactId/access-requests', (apis, request, params) => apis.sharing.requestAccess(request, param(params, 'artifactId'))),
  route('GET', '/api/artifacts/:artifactId/sharing/people', (apis, request, params) => apis.sharing.findPerson(request, param(params, 'artifactId'))),
  route('GET', '/api/artifacts/:artifactId/data', (apis, request, params) => apis.sharedData.listCollections(request, param(params, 'artifactId'))),
  route('GET', '/api/artifacts/:artifactId/data/:collection', (apis, request, params) =>
    apis.sharedData.listDocuments(request, param(params, 'artifactId'), param(params, 'collection')),
  ),
  route('PUT', '/api/artifacts/:artifactId/data/:collection/:documentId', (apis, request, params) =>
    apis.sharedData.putDocument(request, param(params, 'artifactId'), param(params, 'collection'), param(params, 'documentId')),
  ),
  route('DELETE', '/api/artifacts/:artifactId/data/:collection/:documentId', (apis, request, params) =>
    apis.sharedData.deleteDocument(request, param(params, 'artifactId'), param(params, 'collection'), param(params, 'documentId')),
  ),
]

/** Matches /api requests to their handler and turns errors the caller can fix into JSON responses. */
export class ApiRoutes {
  static async respond(request: Request, context: ApiContext): Promise<Response> {
    const requestUrl = new URL(request.url)
    const pathMatches = API_ROUTES.map(apiRoute => ({ apiRoute, match: apiRoute.pattern.exec(requestUrl) })).filter(candidate => candidate.match !== null)
    try {
      await context.requestIdentity.rejectRefusedToken()
      if (pathMatches.length === 0) throw HttpError.notFound(`API route ${requestUrl.pathname}`)
      const methodMatch = pathMatches.find(candidate => candidate.apiRoute.method === request.method)
      if (!methodMatch) throw HttpError.methodNotAllowed(request.method)
      if (methodMatch.apiRoute.changesCurrentWorkspace) await context.requireNamedWorkspace(request)
      const params = await ApiRoutes.#withArtifactId(methodMatch.match?.pathname.groups ?? {}, context)
      return await methodMatch.apiRoute.respond(new Apis(context), request, params)
    } catch (error) {
      if (error instanceof HttpError) return error.toResponse()
      throw error
    }
  }

  // People hand agents links, not ids, so :artifactId also takes a link's address segment or short id. Only the
  // id is resolved here; every handler still applies its own access rule, so a stranger learns nothing new.
  static async #withArtifactId(params: RouteParams, context: ApiContext): Promise<RouteParams> {
    const requested = params.artifactId
    if (requested === undefined) return params
    const reference = ArtifactPath.parse(decodeURIComponent(requested))
    if (reference?.kind !== 'short_id') return params
    const summary = await context.gate.find(reference)
    return summary ? { ...params, artifactId: encodeURIComponent(summary.artifactId) } : params
  }
}
