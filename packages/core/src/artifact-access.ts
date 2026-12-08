import type { AccessTokenScope } from './access-token-repository.ts'
import type { GrantRole } from './artifact-access-repository.ts'
import type { ArtifactRemoval } from './artifact-removal.ts'
import type { ArtifactSharing, ArtifactSummary, ArtifactVisibility } from './artifact-repository.ts'
import type { WorkspaceRole } from './workspace-repository.ts'

export interface ArtifactViewer {
  /** null for an anonymous visitor of a public link. */
  userId: string | null
  /** The viewer's role in the artifact's workspace; null when they are not a member. */
  workspaceRole: WorkspaceRole | null
  grantRole: GrantRole | null
  /** The viewer has entered the public link's password, or the link has none. */
  publicLinkUnlocked: boolean
  /** The scope of the API token behind the request; null for a person in the browser. */
  tokenScope: AccessTokenScope | null
}

export interface ArtifactPermissions {
  canView: boolean
  canComment: boolean
  canEdit: boolean
  canManageSharing: boolean
  canWriteSharedData: boolean
  canRename: boolean
  /** Removing hides the artifact from everyone; an admin may remove any artifact without being able to view it. */
  canRemove: boolean
  /** Only a removed artifact can be restored, and only until it is purged. */
  canRestore: boolean
  canReadComments: boolean
  /** The version history and older versions, which name the people who published them. */
  canSeeVersions: boolean
  /** Every collection of shared data at once, as the data tab lists it; the page's own SDK calls need only canView. */
  canBrowseSharedData: boolean
  /** The viewer could open the public link after entering its password. */
  needsPublicLinkPassword: boolean
}

/**
 * Whether a link to the artifact may go out to strangers, on X or anywhere else, and if not, why. Only `ready` and
 * `expires` are on the author's personal page; a link that has already expired reads as `not_public`, since it no
 * longer opens.
 */
export type ShareReadiness =
  | { kind: 'ready' }
  | { kind: 'expires'; at: number }
  | { kind: 'not_listed' }
  | { kind: 'not_public' }
  | { kind: 'has_password' }
  | { kind: 'public_links_off' }
  | { kind: 'removed' }

/** Something a viewer may or may not do; the password prompt is a state, not a permission. */
export type ArtifactPermission = Exclude<keyof ArtifactPermissions, 'needsPublicLinkPassword'>

// An agent with a publish token works on artifacts but never changes who can see them, nor removes or restores them.
const WITHHELD_BY_TOKEN_SCOPE: Record<AccessTokenScope, readonly ArtifactPermission[]> = {
  publish: ['canManageSharing', 'canRemove', 'canRestore'],
  full: [],
}

const NO_PERMISSIONS: ArtifactPermissions = {
  canView: false,
  canComment: false,
  canEdit: false,
  canManageSharing: false,
  canWriteSharedData: false,
  canRename: false,
  canRemove: false,
  canRestore: false,
  canReadComments: false,
  canSeeVersions: false,
  canBrowseSharedData: false,
  needsPublicLinkPassword: false,
}

// Everyone inside the artifact's circle, whatever their role, sees its comments, history and data.
const INSIDE_VIEW: ArtifactPermissions = { ...NO_PERMISSIONS, canView: true, canReadComments: true, canSeeVersions: true, canBrowseSharedData: true }

// A viewer role uses the page, shared data included; a commenter also comments; an editor also publishes.
const GRANT_PERMISSIONS: Record<GrantRole, ArtifactPermissions> = {
  viewer: { ...INSIDE_VIEW, canWriteSharedData: true },
  commenter: { ...INSIDE_VIEW, canComment: true, canWriteSharedData: true },
  editor: { ...INSIDE_VIEW, canComment: true, canEdit: true, canWriteSharedData: true },
}
const AUTHOR_PERMISSIONS: ArtifactPermissions = { ...INSIDE_VIEW, canComment: true, canEdit: true, canManageSharing: true, canWriteSharedData: true, canRename: true, canRemove: true }

/** The one place that decides what a viewer may do with an artifact. */
export class ArtifactAccess {
  readonly #summary: ArtifactSummary
  readonly #publicLinksEnabled: boolean
  readonly #now: number

  constructor(summary: ArtifactSummary, workspacePublicLinksEnabled: boolean, now: number) {
    this.#summary = summary
    this.#publicLinksEnabled = workspacePublicLinksEnabled
    this.#now = now
  }

  get publicLinkActive(): boolean {
    const { visibility, publicLinkExpiresAt } = this.#summary.sharing
    const notExpired = publicLinkExpiresAt === null || publicLinkExpiresAt > this.#now
    return visibility === 'public_link' && this.#publicLinksEnabled && notExpired
  }

  /** On the author's personal page: listed, and anyone may open it now without a password. */
  get onPersonalPage(): boolean {
    const { listed, publicLinkPasswordHash } = this.#summary.sharing
    return listed && this.publicLinkActive && publicLinkPasswordHash === null && this.#summary.removal === null
  }

  // Asked in the order an author would fix them, so the first answer names the first thing to change.
  get shareReadiness(): ShareReadiness {
    const { visibility, publicLinkPasswordHash, publicLinkExpiresAt, listed } = this.#summary.sharing
    if (this.#summary.removal !== null) return { kind: 'removed' }
    if (visibility !== 'public_link') return { kind: 'not_public' }
    if (!this.#publicLinksEnabled) return { kind: 'public_links_off' }
    if (publicLinkPasswordHash !== null) return { kind: 'has_password' }
    if (!this.publicLinkActive) return { kind: 'not_public' }
    if (!listed) return { kind: 'not_listed' }
    return publicLinkExpiresAt === null ? { kind: 'ready' } : { kind: 'expires', at: publicLinkExpiresAt }
  }

  /** Only a public link anyone can open may be listed; a password or another visibility rules it out. */
  static listable(sharing: Pick<ArtifactSharing, 'visibility' | 'publicLinkPasswordHash'>): boolean {
    return sharing.visibility === 'public_link' && sharing.publicLinkPasswordHash === null
  }

  // A removed artifact is gone for everyone; the only thing left to do with it is restore it.
  permissionsFor(viewer: ArtifactViewer): ArtifactPermissions {
    const permissions = { ...this.#personPermissions(viewer) }
    for (const withheldPermission of this.withheldByTokenScope(viewer)) permissions[withheldPermission] = false
    return permissions
  }

  /** What the viewer's person may do here but the token they sent may not. */
  withheldByTokenScope(viewer: ArtifactViewer): ArtifactPermission[] {
    if (viewer.tokenScope === null) return []
    const personPermissions = this.#personPermissions(viewer)
    return WITHHELD_BY_TOKEN_SCOPE[viewer.tokenScope].filter(permission => personPermissions[permission])
  }

  #personPermissions(viewer: ArtifactViewer): ArtifactPermissions {
    const removal = this.#summary.removal
    if (removal !== null) return { ...NO_PERMISSIONS, canRestore: this.#mayRestore(viewer, removal) }
    if (this.#isAuthor(viewer)) return AUTHOR_PERMISSIONS
    const sharedPermissions = ArtifactAccess.#widest([this.#grantPermissions(viewer), this.#memberPermissions(viewer), this.#publicLinkPermissions(viewer)])
    return { ...sharedPermissions, canRename: sharedPermissions.canEdit, canRemove: ArtifactAccess.#isAdmin(viewer) }
  }

  #mayRestore(viewer: ArtifactViewer, removal: ArtifactRemoval): boolean {
    if (removal.isPastRestoring(this.#now) || removal.byOperator) return false
    const authorMayRestore = this.#isAuthor(viewer) && !removal.removedAsAdmin
    return ArtifactAccess.#isAdmin(viewer) || authorMayRestore
  }

  // Author rights follow membership: an author who left or was removed keeps only what grants and the link give.
  #isAuthor(viewer: ArtifactViewer): boolean {
    return viewer.userId !== null && viewer.userId === this.#summary.authorId && viewer.workspaceRole !== null
  }

  static #isAdmin(viewer: ArtifactViewer): boolean {
    return viewer.workspaceRole === 'admin'
  }

  /** Grants are the list of people of a 指定的人 artifact; under any other visibility they are kept but do nothing. */
  // A private artifact is the author's alone; at every other level the people list can give someone more than the level does.
  static grantsApplyUnder(visibility: ArtifactVisibility): boolean {
    return visibility !== 'private'
  }

  #grantPermissions(viewer: ArtifactViewer): ArtifactPermissions {
    const grantsApply = ArtifactAccess.grantsApplyUnder(this.#summary.sharing.visibility) && viewer.grantRole !== null
    return grantsApply ? GRANT_PERMISSIONS[viewer.grantRole as GrantRole] : NO_PERMISSIONS
  }

  #memberPermissions(viewer: ArtifactViewer): ArtifactPermissions {
    const { visibility, workspaceGrantRole } = this.#summary.sharing
    const openToMembers = visibility === 'workspace' || visibility === 'public_link'
    return openToMembers && viewer.workspaceRole !== null ? GRANT_PERMISSIONS[workspaceGrantRole] : NO_PERMISSIONS
  }

  #publicLinkPermissions(viewer: ArtifactViewer): ArtifactPermissions {
    if (!this.publicLinkActive) return NO_PERMISSIONS
    if (!viewer.publicLinkUnlocked) return { ...NO_PERMISSIONS, needsPublicLinkPassword: true }
    // A visitor who reaches the artifact only through its link sees the page, not the people who work on it.
    const { anonymousWriteEnabled, publicLinkShowsComments } = this.#summary.sharing
    return { ...NO_PERMISSIONS, canView: true, canWriteSharedData: anonymousWriteEnabled, canReadComments: publicLinkShowsComments }
  }

  // A permission the viewer holds through any path counts; a password prompt matters only when nothing else lets them in.
  static #widest(candidates: ArtifactPermissions[]): ArtifactPermissions {
    const anyGrants = (permission: keyof ArtifactPermissions) => candidates.some(candidate => candidate[permission])
    const canView = anyGrants('canView')
    return {
      canView,
      canComment: anyGrants('canComment'),
      canEdit: anyGrants('canEdit'),
      canManageSharing: anyGrants('canManageSharing'),
      canWriteSharedData: anyGrants('canWriteSharedData'),
      canRename: anyGrants('canRename'),
      canRemove: anyGrants('canRemove'),
      canRestore: anyGrants('canRestore'),
      canReadComments: anyGrants('canReadComments'),
      canSeeVersions: anyGrants('canSeeVersions'),
      canBrowseSharedData: anyGrants('canBrowseSharedData'),
      needsPublicLinkPassword: !canView && anyGrants('needsPublicLinkPassword'),
    }
  }
}
