import type { ArtifactFile, Repositories, SharedDataBudgets, Workspace, WorkspaceUsage } from '@open-artifact/core'
import { HttpError } from '../http-error.ts'

/**
 * Default limits for one workspace; an instance admin can override each of these per workspace on its settings page.
 * Files live in R2 and shared data in the database, so each has its own limit.
 */
export const WORKSPACE_LIMITS = {
  activeArtifacts: 1000,
  fileBytes: 1024 ** 3,
  sharedDataBytes: 50 * 1024 ** 2,
} as const

export interface EffectiveWorkspaceLimits {
  activeArtifacts: number
  fileBytes: number
  sharedDataBytes: number
}

/** Resolves the effective limits for a workspace, falling back to `WORKSPACE_LIMITS` for unset fields. */
export function workspaceLimitsOf(workspace: Pick<Workspace, 'quotas'> | null | undefined): EffectiveWorkspaceLimits {
  const quotas = workspace?.quotas
  return {
    activeArtifacts: quotas?.maxActiveArtifacts ?? WORKSPACE_LIMITS.activeArtifacts,
    fileBytes: quotas?.maxFileBytes ?? WORKSPACE_LIMITS.fileBytes,
    sharedDataBytes: quotas?.maxSharedDataBytes ?? WORKSPACE_LIMITS.sharedDataBytes,
  }
}

/**
 * How much shared data may be kept. A page's budget is plenty for a poll, a sign-up sheet or a tracker and bounds what
 * anonymous visitors can write; the deployment's keeps the database (10 GB for a D1 database) room for everything else.
 */
export const SHARED_DATA_BUDGETS: SharedDataBudgets = {
  artifactDocuments: 2000,
  artifactBytes: 5 * 1024 ** 2,
  workspaceBytes: WORKSPACE_LIMITS.sharedDataBytes,
  deploymentBytes: 5 * 1024 ** 3,
}

/** Publishes (new artifacts and new versions) one person may make in any 24 hours, across every workspace and token. */
export const PUBLISHES_PER_PERSON_PER_DAY = 300
/** Upper bound accepted when an instance admin overrides the 24-hour per-person publish limit. */
export const MAX_PUBLISHES_PER_PERSON_PER_DAY = 1_000_000

const DAY_MS = 24 * 60 * 60 * 1000

/** Who publishes what where, for the limits on publishing. */
export interface Publication {
  publisherId: string
  workspaceId: string
  files: ArtifactFile[]
  newArtifact: boolean
}

const REMOVE_HINT = "remove artifacts the workspace no longer needs on the web page (Remove, in an artifact's menu)"
// A removed artifact's files count until the purge 30 days later, so removing alone frees no space.
const FREE_SPACE_HINT = `${REMOVE_HINT}, then delete them forever under Recently deleted (最近删除) on the home page, or wait 30 days for the purge`

/** Refuses a publish or a restore before anything is written when it would go over a limit. */
export class PublishLimits {
  readonly #repositories: Repositories
  readonly #publishesPerPersonPerDay: number

  constructor(repositories: Repositories, publishesPerPersonPerDay: number = PUBLISHES_PER_PERSON_PER_DAY) {
    this.#repositories = repositories
    this.#publishesPerPersonPerDay = publishesPerPersonPerDay
  }

  static bytesOf(files: ArtifactFile[]): number {
    return files.reduce((total, file) => total + file.body.byteLength, 0)
  }

  /**
   * Runs `publish` once the workspace has room and the publisher has a publish left today. A new version adds its
   * files; a new artifact also takes one of the workspace's artifacts. Either takes one of the publisher's daily
   * publishes, only once the workspace has room, and gives it back when it throws, or when `counts` says its outcome
   * cost nothing, such as a version conflict found before any file was stored.
   */
  async publishWithin<Outcome>(publication: Publication, publish: () => Promise<Outcome>, counts: (outcome: Outcome) => boolean = () => true): Promise<Outcome> {
    await this.#ensureWorkspaceRoom(publication)
    const now = Date.now()
    const entryId = await this.#repositories.publishLog.record(publication.publisherId, now, { max: this.#publishesPerPersonPerDay, since: now - DAY_MS })
    if (entryId === null) {
      const message =
        `you have published ${this.#publishesPerPersonPerDay} times in the last 24 hours, the most one person may, counting every workspace and token; ` +
        'nothing was published. Try again later; each publish counts for 24 hours'
      throw new HttpError(429, 'publish_limit_reached', message)
    }
    try {
      const outcome = await publish()
      if (!counts(outcome)) await this.#repositories.publishLog.release(entryId)
      return outcome
    } catch (error) {
      await this.#repositories.publishLog.release(entryId)
      throw error
    }
  }

  async #ensureWorkspaceRoom({ workspaceId, files, newArtifact }: Publication): Promise<void> {
    const [usage, workspace] = await Promise.all([
      this.#repositories.artifacts.usageOf(workspaceId),
      this.#repositories.workspaces.findWorkspace(workspaceId),
    ])
    const limits = workspaceLimitsOf(workspace)
    if (newArtifact) PublishLimits.#ensureArtifactRoom(usage, limits.activeArtifacts, 'published')
    const addedBytes = PublishLimits.bytesOf(files)
    if (usage.fileBytes + addedBytes <= limits.fileBytes) return
    const message =
      `this workspace stores ${PublishLimits.#size(usage.fileBytes)} of files, of the ${PublishLimits.#size(limits.fileBytes)} it may store, ` +
      `and these files add ${PublishLimits.#size(addedBytes)}; nothing was published. Every version's files count, and a removed artifact's ` +
      `files count until it is purged 30 days after removal. To make room, ${FREE_SPACE_HINT}, or publish smaller files`
    throw new HttpError(413, 'workspace_quota_reached', message)
  }

  // Its files never stopped counting, so only the number of artifacts can go over.
  async ensureRoomToRestore(workspaceId: string): Promise<void> {
    const [usage, workspace] = await Promise.all([
      this.#repositories.artifacts.usageOf(workspaceId),
      this.#repositories.workspaces.findWorkspace(workspaceId),
    ])
    PublishLimits.#ensureArtifactRoom(usage, workspaceLimitsOf(workspace).activeArtifacts, 'restored')
  }

  static #ensureArtifactRoom(usage: WorkspaceUsage, maxActiveArtifacts: number, outcome: 'published' | 'restored'): void {
    if (usage.activeArtifacts < maxActiveArtifacts) return
    const message =
      `this workspace already has ${usage.activeArtifacts} artifacts, its limit of ${maxActiveArtifacts}; nothing was ${outcome}. ` +
      `To make room, ${REMOVE_HINT}` +
      '; a removed artifact stops counting at once. Or publish a new version of an existing artifact instead'
    throw new HttpError(403, 'workspace_quota_reached', message)
  }

  static #size(bytes: number): string {
    const mebibytes = bytes / 1024 ** 2
    return mebibytes >= 1024 ? `${(mebibytes / 1024).toFixed(2)} GiB` : `${mebibytes.toFixed(1)} MiB`
  }
}
