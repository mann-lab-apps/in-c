import { mkdir, readFile, rename, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parse, safeParse } from 'zod'
import { z } from 'zod/mini'
import {
  invalidRecentIndexMessage, invalidRecentRegistrationTargetMessage, recentRegistrationRevisionMismatchMessage
} from '../desktop-recent-index'
import { createFileQueue, replaceFromTemporary } from './file-operations'
import { encodeNativeProject } from '../project/schema'
import { assertSaveTargetUnchanged, fileRevision, readSaveTarget } from './file-revision'
import { readMusicXmlFile } from './musicxml-files'
import { readNativeProjectFile } from './project-files'

const entry = z.object({
  filePath: z.string().check(z.minLength(1), z.maxLength(4096)),
  fileName: z.string().check(z.minLength(1), z.maxLength(1024)),
  openedAt: z.string().check(z.maxLength(64)),
  format: z.optional(z.literal('native'))
})
export type RecentScoreFile = z.infer<typeof entry>
export type RecentFileInput = Omit<RecentScoreFile, 'openedAt'> & { requireExistingFile?: boolean; expectedRevision?: string }
export type RecentSaveReceipt = { files: RecentScoreFile[] } | { error: string }
export type RecentIndexRepair = { files: RecentScoreFile[]; archivedPath?: string }

class InvalidRecentIndexError extends Error {
  constructor(cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause)
    super(`${invalidRecentIndexMessage} ${detail}`, { cause })
  }
}

export async function assertSavedScoreFile(file: Pick<RecentScoreFile, 'filePath' | 'format'>, expectedRevision?: string): Promise<void> {
  const { filePath, format } = file
  try {
    if (!(await stat(filePath)).isFile()) throw new Error(`${invalidRecentRegistrationTargetMessage} ${filePath}`)
    if (expectedRevision === undefined) return
    // Use the same content revision as saving, without opening a writable file session.
    const contents = format === 'native'
      ? encodeNativeProject(await readNativeProjectFile(filePath))
      : await readMusicXmlFile(filePath)
    if (fileRevision(contents) !== expectedRevision) {
      throw new Error(`${recentRegistrationRevisionMismatchMessage} ${filePath}`)
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new Error(`${invalidRecentRegistrationTargetMessage} ${filePath}`, { cause: error })
    }
    throw error
  }
}

export class RecentFileStore {
  private readonly enqueue = createFileQueue()
  constructor(private readonly path: () => string) {}
  list(): Promise<RecentScoreFile[]> { return this.enqueue(() => this.read()) }
  add({ requireExistingFile, expectedRevision, ...file }: RecentFileInput): Promise<RecentScoreFile[]> {
    const next = parse(entry, { ...file, openedAt: new Date().toISOString() })
    return this.enqueue(async () => {
      const rows = [next, ...(await this.read()).filter(row => row.filePath !== next.filePath)].slice(0, 5)
      if (requireExistingFile === true || expectedRevision !== undefined) {
        await assertSavedScoreFile(next, expectedRevision)
      }
      await this.write(rows)
      return rows
    })
  }
  remove(path: string): Promise<RecentScoreFile[]> {
    return this.enqueue(async () => {
      const rows = (await this.read()).filter(row => row.filePath !== path)
      await this.write(rows)
      return rows
    })
  }
  repair(): Promise<RecentIndexRepair> {
    return this.enqueue(async () => {
      const path = this.path()
      const before = await readSaveTarget(path)
      try {
        return { files: await this.read(path) }
      } catch (error) {
        if (!(error instanceof InvalidRecentIndexError) || !before?.isFile()) throw error
      }
      // Moving the invalid index preserves its bytes and leaves a missing index for the next add.
      const archivedPath = join(dirname(path), `recent-index-backup-${randomUUID()}.json`)
      await assertSaveTargetUnchanged(path, path, before, '최근 악보 목록 파일이 변경되었습니다. 다시 시도해 주세요.')
      await rename(path, archivedPath)
      return { files: [], archivedPath }
    })
  }
  private async read(path = this.path()): Promise<RecentScoreFile[]> {
    try {
      const text = await readFile(path, 'utf8')
      if (Buffer.byteLength(text) > 128 * 1024) throw new InvalidRecentIndexError('Recent file index exceeds size limit.')
      let parsed: unknown
      try { parsed = JSON.parse(text) } catch (error) { throw new InvalidRecentIndexError(error) }
      if (!Array.isArray(parsed)) throw new InvalidRecentIndexError('Recent file index must be an array.')
      return parsed.flatMap(value => { const result = safeParse(entry, value); return result.success ? [result.data] : [] }).slice(0, 5)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }
  private async write(rows: RecentScoreFile[]): Promise<void> {
    const path = this.path()
    await mkdir(dirname(path), { recursive: true })
    const temporary = join(dirname(path), `.recent-${randomUUID()}.tmp`)
    await replaceFromTemporary(temporary, path, handle => handle.writeFile(JSON.stringify(rows)))
  }
}
