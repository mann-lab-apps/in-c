import { access, open, realpath, rename, rm, stat } from 'node:fs/promises'
import { constants, type BigIntStats } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { resolveOutputFileTarget } from './output-file-target'
import { decodeMusicXmlFile, encodeMusicXmlFile, MAX_MUSICXML_BYTES } from '../musicxml/container'
import { assertSaveTargetUnchanged, fileRevision, readSaveTarget, unreadableSaveTargetConflict } from './file-revision'
import type { AutosaveFileStore, MusicXmlOrigin } from './autosave-files'

const separateCopyRequired = '열거나 저장한 원본 악보와 다른 경로로 내보내 주세요.'
const changedOnDisk = 'MusicXML file changed on disk. Reopen it or save to another file.'

async function readMusicXmlSnapshot(filePath: string): Promise<{ bytes: Buffer; info: BigIntStats }> {
  const handle = await open(filePath, 'r')
  try {
    const info = await handle.stat({ bigint: true })
    if (info.size > MAX_MUSICXML_BYTES) throw new Error('MusicXML 파일은 32 MiB 이하여야 합니다.')
    return { bytes: await handle.readFile(), info }
  } finally { await handle.close() }
}

export async function readMusicXmlFile(filePath: string): Promise<string> {
  return decodeMusicXmlFile((await readMusicXmlSnapshot(filePath)).bytes, filePath)
}

export class MusicXmlFileSession {
  private readonly writablePaths = new Set<string>()
  private readonly openedOrSavedPaths = new Set<string>()
  private readonly revisions = new Map<string, string>()
  private readonly originalFileIds = new Set<string>()
  private pendingIO: Promise<void> = Promise.resolve()

  constructor(
    private readonly backup: (filePath: string) => Promise<unknown>,
    private readonly recovery?: Pick<AutosaveFileStore,
      'prepareMusicXmlReplacement' | 'discardMusicXmlReplacement' | 'pendingMusicXmlReplacementId' | 'trackMusicXmlReplacement'>
  ) {}

  async open(filePath: string): Promise<string> {
    return (await this.openSnapshot(filePath)).contents
  }

  openSnapshot(filePath: string): Promise<{ contents: string; revision: string; origin: MusicXmlOrigin }> {
    return this.enqueue(async () => {
      const path = await realpath(filePath)
      const { bytes, info } = await readMusicXmlSnapshot(path)
      const contents = decodeMusicXmlFile(bytes, filePath)
      const revision = fileRevision(contents)
      this.revisions.set(path, revision)
      const id = retainedFileId(info)
      if (id !== undefined) this.originalFileIds.add(id)
      this.authorizeSave(filePath)
      this.openedOrSavedPaths.add(filePath)
      return { contents, revision, origin: { path, fileId: id } }
    })
  }

  authorizeSave(filePath: string): void {
    this.writablePaths.add(filePath)
  }

  async save(filePath: string, contents: string, expectedRevision?: string): Promise<string> {
    return (await this.saveSnapshot(filePath, contents, expectedRevision)).revision
  }

  async saveSnapshot(
    filePath: string, contents: string, expectedRevision?: string, protectedOrigin?: MusicXmlOrigin
  ): Promise<{ revision: string; origin: MusicXmlOrigin }> {
    if (!this.writablePaths.has(filePath)) {
      throw new Error('먼저 파일 열기 또는 저장 대화상자에서 파일을 선택해 주세요.')
    }
    const revision = fileRevision(contents)
    return this.enqueue(async () => {
      const targetPath = await resolveOutputFileTarget(filePath)
      const fileId = await this.replace(filePath, targetPath, contents, revision, expectedRevision, protectedOrigin)
      this.openedOrSavedPaths.add(filePath)
      return { revision, origin: { path: targetPath, fileId } }
    })
  }

  async exportCopy(filePath: string, contents: string, protectedOrigin?: MusicXmlOrigin): Promise<void> {
    return this.enqueue(async () => {
      const target = await fileIdentity(filePath)
      // Keep protecting the original if its selected name or directory changes.
      if (this.revisions.has(target.path) || (target.fileId !== undefined && this.originalFileIds.has(target.fileId))) {
        throw new Error(separateCopyRequired)
      }
      for (const source of this.openedOrSavedPaths) {
        const original = await fileIdentity(source).catch(error => {
          // A previous score's directory can move while another score is open.
          const code = (error as NodeJS.ErrnoException).code
          if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error
          return undefined
        })
        if (!original) continue
        if (target.path === original.path ||
            (target.inode !== undefined && target.inode === original.inode)) {
          throw new Error(separateCopyRequired)
        }
      }
      // Keep the exact destination validated against the opened scores.
      await this.replace(filePath, target.path, contents, undefined, undefined, protectedOrigin)
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pendingIO.then(operation)
    this.pendingIO = result.then(() => {}, () => {})
    return result
  }

  private async replace(
    filePath: string, targetPath: string, contents: string, revision?: string, expectedRevision?: string,
    protectedOrigin?: MusicXmlOrigin
  ): Promise<string | undefined> {
    // A valid selected filename may already fill the filesystem component limit.
    const temporaryPath = join(dirname(targetPath), `.studio-musicxml-${randomUUID()}.tmp`)
    const before = await readSaveTarget(targetPath)
    const targetId = protectedOrigin && before ? retainedFileId(before) : undefined
    const pendingOriginId = protectedOrigin && (targetId !== undefined || revision !== undefined)
      ? await this.recovery?.pendingMusicXmlReplacementId(protectedOrigin)
      : undefined
    if (protectedOrigin) {
      if (targetPath === protectedOrigin.path || (targetId !== undefined &&
        (targetId === protectedOrigin.fileId || targetId === pendingOriginId))) {
        throw new Error(separateCopyRequired)
      }
    }
    // Encode by the selected name while writing to its resolved destination.
    const bytes = encodeMusicXmlFile(contents, filePath)
    // Atomic replacement must respect the selected file's write permissions.
    if (before) await access(targetPath, constants.W_OK)
    const expected = revision === undefined ? undefined : expectedRevision ?? this.revisions.get(targetPath)
    if (expected !== undefined) {
      let previous: Buffer | undefined
      try {
        previous = (await readMusicXmlSnapshot(filePath)).bytes
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      let current: string | undefined
      if (previous) {
        try {
          current = fileRevision(decodeMusicXmlFile(previous, filePath))
        } catch (error) {
          throw unreadableSaveTargetConflict(changedOnDisk, error)
        }
      }
      if (expected !== current) throw new Error(changedOnDisk)
    }
    await this.backup(targetPath)
    const previousId = expected !== undefined && before ? retainedFileId(before) : undefined
    const previousOrigin = previousId ? { path: targetPath, fileId: previousId } : undefined
    let created = false
    let prepared = false
    let savedFileId: string | undefined
    try {
      const handle = await open(temporaryPath, 'wx', 0o600)
      created = true
      try {
        await handle.writeFile(bytes)
        if (before) await handle.chmod(Number(before.mode & 0o777n))
        if (revision !== undefined) savedFileId = retainedFileId(await handle.stat({ bigint: true }))
      } finally { await handle.close() }
      if (this.recovery && previousOrigin && savedFileId) {
        // Both identities remain protected if the process exits during the rename.
        // Unavailable recovery storage must not prevent a user-selected score save.
        prepared = await this.recovery.prepareMusicXmlReplacement(previousOrigin, { path: targetPath, fileId: savedFileId })
          .then(() => true, () => false)
      }
      await assertSaveTargetUnchanged(filePath, targetPath, before, changedOnDisk)
      await rename(temporaryPath, targetPath)
    } catch (error) {
      if (created) await rm(temporaryPath, { force: true }).catch(() => undefined)
      if (prepared && previousOrigin) await this.recovery?.discardMusicXmlReplacement(previousOrigin).catch(() => {})
      throw error
    }
    if (revision !== undefined) {
      this.revisions.set(targetPath, revision)
      if (protectedOrigin) {
        // A separate save replaces the renderer's active origin.
        this.openedOrSavedPaths.add(protectedOrigin.path)
        if (protectedOrigin.fileId) this.originalFileIds.add(protectedOrigin.fileId)
        if (pendingOriginId) this.originalFileIds.add(pendingOriginId)
      }
    }
    if (savedFileId !== undefined) this.originalFileIds.add(savedFileId)
    if (previousOrigin && savedFileId) {
      // The score is already saved, so the renderer can retry a failed recovery refresh.
      await this.recovery?.trackMusicXmlReplacement(previousOrigin, { path: targetPath, fileId: savedFileId }).catch(() => {})
    }
    return savedFileId
  }
}

function retainedFileId(info: BigIntStats): string | undefined {
  // Creation time distinguishes a live original from a later reuse of its inode.
  if (info.ino === 0n || info.birthtimeNs <= 0n) return undefined
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`
}

async function fileIdentity(filePath: string): Promise<{ path: string; inode?: string; fileId?: string }> {
  try {
    const info = await stat(filePath, { bigint: true })
    return { path: await resolveOutputFileTarget(filePath), inode: `${info.dev}:${info.ino}`, fileId: retainedFileId(info) }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return { path: await resolveOutputFileTarget(filePath) }
  }
}
