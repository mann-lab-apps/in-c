import { access, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { decodeNativeProject, encodeNativeProject, MAX_PROJECT_BYTES, type NativeProject } from '../project/schema'
import { resolveOutputFileTarget } from './output-file-target'
import { assertSaveTargetUnchanged, fileRevision, readSaveTarget, unreadableSaveTargetConflict } from './file-revision'

const changedOnDisk = 'Native project changed on disk. Reopen it or save to another file.'

interface NativeProjectSnapshot {
  project: NativeProject
  contents: string
  revision: string
}

async function readNativeProjectContents(filePath: string): Promise<string> {
  if ((await stat(filePath)).size > MAX_PROJECT_BYTES) throw new Error('Chromatics project exceeds the 16 MiB limit.')
  return readFile(filePath, 'utf8')
}

export async function readNativeProjectFile(filePath: string): Promise<NativeProject> {
  return decodeNativeProject(await readNativeProjectContents(filePath))
}

export class NativeProjectFileSession {
  private readonly writable = new Set<string>()
  private readonly revisions = new Map<string, string>()
  private pendingIO: Promise<void> = Promise.resolve()

  constructor(
    private readonly backup: (filePath: string) => Promise<unknown>,
    private readonly replaceFile: typeof rename = rename
  ) {}

  async open(filePath: string): Promise<NativeProject> {
    return (await this.openSnapshot(filePath)).project
  }

  openSnapshot(filePath: string): Promise<NativeProjectSnapshot> {
    return this.enqueue(async () => {
      const path = await realpath(filePath)
      const project = await readNativeProjectFile(path)
      const contents = encodeNativeProject(project)
      const revision = fileRevision(contents)
      this.revisions.set(path, revision)
      this.authorizeSave(filePath)
      return { project, contents, revision }
    })
  }

  authorizeSave(filePath: string): void {
    this.writable.add(filePath)
  }

  async save(filePath: string, project: NativeProject, expectedRevision?: string, revisionPath = filePath): Promise<string> {
    if (!this.writable.has(filePath)) throw new Error('Select a native project in the file dialog before saving.')
    // Snapshot before any asynchronous disk operation, including queued writes.
    const contents = encodeNativeProject(project)
    return this.enqueue(async () => {
      const target = await resolveOutputFileTarget(filePath)
      const sameFile = revisionPath === filePath ||
        (expectedRevision !== undefined && await realpath(revisionPath).catch(() => undefined) === target)
      return this.replace(filePath, target, contents, sameFile ? expectedRevision : undefined)
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pendingIO.then(operation)
    this.pendingIO = result.then(() => {}, () => {})
    return result
  }

  private async replace(filePath: string, path: string, contents: string, expectedRevision?: string): Promise<string> {
    const before = await readSaveTarget(path)
    // A read that was ignored by the editor may have updated the path cache.
    const expected = expectedRevision ?? this.revisions.get(path)
    let existing: string | undefined
    if (before) {
      const previous = await readNativeProjectContents(path)
      try {
        existing = fileRevision(encodeNativeProject(decodeNativeProject(previous)))
      } catch (error) {
        if (expected === undefined) throw error
        throw unreadableSaveTargetConflict(changedOnDisk, error)
      }
    }
    if (expected !== undefined && expected !== existing) throw new Error(changedOnDisk)
    // Keep the revision check and original bytes when replacement is not writable.
    if (existing !== undefined) await access(path, constants.W_OK)
    // The selected filename can already fill the filesystem's component limit.
    // Keep the atomic temporary file in the same directory without appending to it.
    const temporary = join(dirname(path), `.chromatics-${randomUUID()}.tmp`)
    let created = false
    try {
      const handle = await open(temporary, 'wx', 0o600)
      created = true
      try {
        await handle.writeFile(contents, 'utf8')
        if (before) await handle.chmod(Number(before.mode & 0o777n))
        await handle.sync()
      } finally { await handle.close() }
      await this.backup(path)
      await assertSaveTargetUnchanged(filePath, path, before, changedOnDisk)
      await this.replaceFile(temporary, path)
    } catch (error) {
      if (created) await rm(temporary, { force: true }).catch(() => undefined)
      throw error
    }
    const revision = fileRevision(contents)
    this.revisions.set(path, revision)
    return revision
  }
}
