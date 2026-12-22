import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { SavedScoreFileVersion } from '../desktop-save-status'
import { encodeNativeProject, MAX_PROJECT_BYTES, nativeProjectSchema, scoreSchema, validateNativeProject } from '../project/schema'
import { LEGACY_TICK_SCALE, rescaleScoreTicks, scoreNeedsExtendedTuplets, scoreNeedsFineTicks } from '../project/tick-resolution'
import { TICKS_PER_QUARTER } from '../score-core'

const musicXmlOriginSchema = z.strictObject({
  path: z.string().min(1).max(4096),
  fileId: z.string().regex(/^-?\d+:\d+:\d+$/).max(128).optional()
})
export type MusicXmlOrigin = z.infer<typeof musicXmlOriginSchema>

const snapshotSchema = z.strictObject({
  score: z.unknown(), project: nativeProjectSchema.optional(),
  tickRate: z.literal(TICKS_PER_QUARTER).optional(),
  musicXmlOrigin: musicXmlOriginSchema.optional().catch(undefined),
  metadata: z.strictObject({ title: z.string().max(8192), updatedAt: z.string().max(64), version: z.string().max(64) })
})
export type AutosaveSnapshot = z.infer<typeof snapshotSchema>
export type RecoveryOwnership = { recoveryId: string; recoveryDocumentId: string }
type RecoveryMatch = Pick<RecoveryOwnership, 'recoveryId'> | Pick<RecoveryOwnership, 'recoveryDocumentId'>
export type AutosaveClearRequest =
  | { expectedRecoveryDocumentId: string; savedFile?: SavedScoreFileVersion }
  | { expectedRecoveryId: string; savedFile: SavedScoreFileVersion }
const limit = MAX_PROJECT_BYTES * 2 + 65536
const temporaryFileName = /^\.autosave-([1-9]\d{0,9})-[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.tmp$/
const originFilePattern = /^\.autosave-origin-[\da-f]{64}\.json$/
const replacementFilePattern = /^\.autosave-replacement-[\da-f]{64}\.json$/

function originFileName(contents: string | Buffer): string {
  return `.autosave-origin-${createHash('sha256').update(contents).digest('hex')}.json`
}

function replacementFileName(origin: MusicXmlOrigin): string {
  return `.autosave-replacement-${createHash('sha256').update(recoveryOriginKey(origin)).digest('hex')}.json`
}

async function readMusicXmlOrigin(path: string): Promise<MusicXmlOrigin | undefined> {
  try {
    if ((await stat(path)).size > 32768) return undefined
    return musicXmlOriginSchema.parse(JSON.parse(await readFile(path, 'utf8')))
  } catch {
    // Recovery remains available if its optional protection record is missing or unreadable.
    return undefined
  }
}

async function replaceRecoveryFile(path: string, contents: string): Promise<void> {
  const temporary = join(dirname(path), `.autosave-${process.pid}-${randomUUID()}.tmp`)
  let removeTemporary = false
  try {
    const handle = await open(temporary, 'wx', 0o600)
    removeTemporary = true
    try { await handle.writeFile(contents) } finally { await handle.close() }
    await rename(temporary, path)
    removeTemporary = false
  } finally {
    if (removeTemporary) await rm(temporary, { force: true })
  }
}

async function removeUnusedRecoveryFiles(
  directory: string,
  inFlightReplacements: ReadonlySet<string>,
  committedOrigin?: string,
  committedReplacement?: string
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const obsoleteOrigin = originFilePattern.test(entry.name) && entry.name !== committedOrigin
    const obsoleteReplacement = replacementFilePattern.test(entry.name) &&
      entry.name !== committedReplacement && !inFlightReplacements.has(entry.name)
    if (obsoleteOrigin || obsoleteReplacement) {
      await rm(join(directory, entry.name), { force: true }).catch(() => {})
      continue
    }
    const owner = temporaryFileName.exec(entry.name)
    if (!owner) continue
    const pid = Number(owner[1])
    if (pid === process.pid || pid > 0x7fffffff) continue
    try {
      process.kill(pid, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
        await rm(join(directory, entry.name), { force: true }).catch(() => {})
      }
    }
  }
}

export class AutosaveFileStore {
  private pending: Promise<void> = Promise.resolve()
  private committedRecovery: RecoveryOwnership | undefined
  private readonly musicXmlReplacements = new Map<string, MusicXmlOrigin>()
  private readonly inFlightReplacements = new Set<string>()
  constructor(private readonly path: () => string) {}

  prepareMusicXmlReplacement(previous: MusicXmlOrigin, saved: MusicXmlOrigin): Promise<void> {
    return this.enqueue(async () => {
      const directory = dirname(this.path())
      const name = replacementFileName(previous)
      await mkdir(directory, { recursive: true })
      await replaceRecoveryFile(join(directory, name), JSON.stringify(saved))
      this.inFlightReplacements.add(name)
    })
  }

  discardMusicXmlReplacement(previous: MusicXmlOrigin): Promise<void> {
    return this.enqueue(() => this.removeReplacementRecord(previous))
  }

  pendingMusicXmlReplacementId(previous: MusicXmlOrigin): Promise<string | undefined> {
    if (!previous.fileId) return Promise.resolve(undefined)
    return this.enqueue(async () => {
      const replacement = await readMusicXmlOrigin(join(dirname(this.path()), replacementFileName(previous)))
      return replacement?.path === previous.path ? replacement.fileId : undefined
    })
  }

  trackMusicXmlReplacement(previous: MusicXmlOrigin, saved: MusicXmlOrigin): Promise<void> {
    if (!previous.fileId || !saved.fileId || previous.fileId === saved.fileId || previous.path !== saved.path) {
      return Promise.resolve()
    }
    this.musicXmlReplacements.set(recoveryOriginKey(previous), saved)
    return this.enqueue(async () => {
      try {
        if (await this.refreshCommittedMusicXmlOrigin()) await this.removeReplacementRecord(previous)
      } finally {
        this.inFlightReplacements.delete(replacementFileName(previous))
      }
    })
  }

  private async refreshCommittedMusicXmlOrigin(): Promise<boolean> {
    const path = this.path()
    let contents: Buffer
    try {
      if ((await stat(path)).size > limit) return false
      contents = await readFile(path)
      if (contents.length > limit) return false
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
      throw error
    }
    const companion = join(dirname(path), originFileName(contents))
    const origin = await readMusicXmlOrigin(companion)
    if (!origin) return false
    const current = this.followMusicXmlReplacements(origin)
    if (origin !== current) await replaceRecoveryFile(companion, JSON.stringify(current))
    return true
  }

  private async removeReplacementRecord(previous: MusicXmlOrigin): Promise<void> {
    const name = replacementFileName(previous)
    this.inFlightReplacements.delete(name)
    await rm(join(dirname(this.path()), name), { force: true })
  }

  private followMusicXmlReplacements(origin: MusicXmlOrigin): MusicXmlOrigin {
    let current = origin
    while (current.fileId) {
      const next = this.musicXmlReplacements.get(recoveryOriginKey(current))
      if (!next) break
      current = next
    }
    return current
  }

  read(trackRecovery = false): Promise<(AutosaveSnapshot & Partial<RecoveryOwnership>) | null> {
    return this.enqueue(async () => {
      try {
        const path = this.path()
        if ((await stat(path)).size > limit) throw new Error('Autosave exceeds size limit.')
        const contents = await readFile(path, 'utf8')
        if (Buffer.byteLength(contents) > limit) throw new Error('Autosave exceeds size limit.')
        const snapshot = this.validate(JSON.parse(contents), 'file')
        if (!snapshot.project && !snapshot.tickRate) {
          const score = scoreSchema.safeParse(snapshot.score)
          if (score.success) snapshot.score = rescaleScoreTicks(score.data, LEGACY_TICK_SCALE)
        }
        delete snapshot.tickRate
        const musicXmlOrigin = await readMusicXmlOrigin(join(dirname(path), originFileName(contents)))
        if (musicXmlOrigin) snapshot.musicXmlOrigin = musicXmlOrigin
        if (!trackRecovery) return snapshot
        if (!this.committedRecovery) {
          const recoveryId = randomUUID()
          this.committedRecovery = { recoveryId, recoveryDocumentId: recoveryId }
        }
        return { ...snapshot, ...this.committedRecovery }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    })
  }

  write(snapshot: AutosaveSnapshot, allowScoreOnlyFallback = false, ownership?: RecoveryOwnership): Promise<AutosaveSnapshot['metadata']> {
    let wire: AutosaveSnapshot
    try {
      wire = { ...this.validate(snapshot) }
      delete wire.tickRate
      if (wire.project) {
        wire.project = JSON.parse(encodeNativeProject(wire.project))
        wire.score = wire.project!.score
      }
    } catch (error) {
      if (!allowScoreOnlyFallback || !snapshot.project) throw error
      // The imported score is still recoverable if its optional project cannot be encoded.
      return this.write({ score: snapshot.score, metadata: snapshot.metadata, musicXmlOrigin: snapshot.musicXmlOrigin }, false, ownership)
    }
    if (!wire.project) {
      const score = scoreSchema.safeParse(wire.score)
      if (score.success) {
        if (scoreNeedsFineTicks(score.data) || scoreNeedsExtendedTuplets(score.data)) {
          wire.tickRate = TICKS_PER_QUARTER
        } else wire.score = rescaleScoreTicks(score.data, 1 / LEGACY_TICK_SCALE)
      }
    }
    const { musicXmlOrigin, ...recovery } = wire
    const contents = JSON.stringify(recovery)
    if (Buffer.byteLength(contents) > limit) throw new Error('Autosave exceeds size limit.')
    return this.enqueue(async () => {
      const path = this.path()
      const directory = dirname(path)
      await mkdir(directory, { recursive: true })
      let originFile: string | undefined
      let replacementFile: string | undefined
      if (musicXmlOrigin) {
        // Keep the prior record available until the exact new recovery is committed.
        originFile = originFileName(contents)
        const current = this.followMusicXmlReplacements(musicXmlOrigin)
        if (current.fileId) replacementFile = replacementFileName(current)
        await replaceRecoveryFile(join(directory, originFile), JSON.stringify(current))
      }
      await replaceRecoveryFile(path, contents)
      this.committedRecovery = ownership
      await removeUnusedRecoveryFiles(directory, this.inFlightReplacements, originFile, replacementFile)
      return wire.metadata
    })
  }

  clear(expected?: RecoveryMatch, savedFileStillCurrent?: () => Promise<boolean>): Promise<void> {
    return this.enqueue(async () => {
      const currentDocument = expected && 'recoveryDocumentId' in expected
      const ownsRecovery = !expected || (currentDocument
        ? this.committedRecovery?.recoveryDocumentId === expected.recoveryDocumentId
        : this.committedRecovery?.recoveryId === expected.recoveryId)
      if (!currentDocument && !ownsRecovery) return
      // A current save can finish before its first autosave, with another document's recovery on disk.
      if (savedFileStillCurrent && !await savedFileStillCurrent()) return
      if (!ownsRecovery) return
      const path = this.path()
      await rm(path, { force: true })
      this.committedRecovery = undefined
      await removeUnusedRecoveryFiles(dirname(path), this.inFlightReplacements)
    })
  }

  private validate(input: unknown, units: 'editor' | 'file' = 'editor'): AutosaveSnapshot {
    const snapshot = snapshotSchema.parse(input)
    if (snapshot.project) {
      snapshot.project = validateNativeProject(snapshot.project, units)
      snapshot.score = snapshot.project.score
      snapshot.metadata.title = snapshot.project.score.title
    }
    return snapshot
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation)
    this.pending = result.then(() => {}, () => {})
    return result
  }
}

function recoveryOriginKey(origin: MusicXmlOrigin): string {
  return `${origin.path}\0${origin.fileId}`
}
