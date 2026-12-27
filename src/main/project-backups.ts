import { constants, type BigIntStats } from 'node:fs'
import { lstat, mkdir, open, readdir } from 'node:fs/promises'
import { platform } from 'node:os'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { replaceFromTemporary, writeAndSync } from './file-operations'
import { decodeNativeProject, encodeNativeProject, MAX_PROJECT_BYTES } from '../project/schema'
import type { NativeBackupEntry } from '../project/backups'
import { fileRevision, sameFileStat } from './file-revision'
import { readNativeProjectFile } from './project-files'

type BackupMetadata = { info: BigIntStats; title: string; revision?: string }

export class NativeProjectBackupStore {
  private listedIds = new Set<string>()
  private metadata = new Map<string, BackupMetadata>()

  constructor(private readonly directory: () => string) {}

  async create(filePath: string): Promise<void> {
    let contents: string
    try { contents = encodeNativeProject(await readNativeProjectFile(filePath)) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    await mkdir(this.directory(), { recursive: true })
    const destination = join(this.directory(), backupFileName(filePath))
    const temporary = `${destination}.tmp`
    await replaceFromTemporary(temporary, destination, handle => writeAndSync(handle, contents))
  }

  async list(): Promise<NativeBackupEntry[]> {
    const directory = this.directory()
    let files
    try { files = await readdir(directory, { withFileTypes: true }) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.listedIds.clear()
        this.metadata.clear()
        return []
      }
      throw error
    }
    const previousMetadata = this.metadata
    // A same-size Windows overwrite can preserve both timestamps. Cache the
    // decoded title there only when the contents still match.
    const checkContents = platform() === 'win32'
    const metadata = new Map<string, BackupMetadata>()
    const entries: NativeBackupEntry[] = []
    for (const file of files.filter(file => file.isFile() && file.name.endsWith('.chromatics'))) {
      const path = join(directory, file.name)
      const entry: NativeBackupEntry = { id: file.name, fileName: file.name, updatedAt: '' }
      try {
        const info = await lstat(path, { bigint: true })
        entry.updatedAt = info.mtime.toISOString()
        const cached = previousMetadata.get(file.name)
        if (!checkContents && cached && sameFileStat(info, cached.info)) {
          entry.title = cached.title
          metadata.set(file.name, cached)
        } else {
          const { contents, unchanged } = await this.readContents(path, info)
          const revision = checkContents ? fileRevision(contents) : undefined
          entry.title = cached && revision !== undefined && revision === cached.revision
            ? cached.title
            : decodeNativeProject(contents).score.title
          if (unchanged) metadata.set(file.name, { info, title: entry.title, revision })
        }
      } catch (error) { entry.error = error instanceof Error ? error.message : 'Cannot read backup' }
      entries.push(entry)
    }
    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))
    this.listedIds = new Set(entries.map(entry => entry.id))
    this.metadata = metadata
    return entries
  }

  async read(id: string): Promise<string> {
    if (typeof id !== 'string' || !this.listedIds.has(id) || basename(id) !== id) throw new Error('Choose a listed native backup.')
    const { contents } = await this.readContents(join(this.directory(), id))
    return encodeNativeProject(decodeNativeProject(contents))
  }

  private async readContents(path: string, listedStat?: BigIntStats): Promise<{ contents: string; unchanged: boolean }> {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const info = await handle.stat({ bigint: true })
      if (!info.isFile() || info.size > MAX_PROJECT_BYTES) throw new Error('Invalid native backup file or size.')
      const contents = await handle.readFile('utf8')
      // Only retain metadata when the opened file matched the listing during the read.
      const unchanged = listedStat !== undefined && sameFileStat(listedStat, info) &&
        sameFileStat(info, await handle.stat({ bigint: true }).catch(() => undefined))
      return { contents, unchanged }
    } finally { await handle.close() }
  }
}

function backupFileName(filePath: string): string {
  const prefix = `${Date.now()}-${randomUUID()}-`, extension = '.chromatics'
  // Reserve the four-byte .tmp suffix within a 255-byte filename component.
  // Only this internal backup name is shortened; source path/title/data stay intact.
  let remaining = 251 - Buffer.byteLength(prefix) - Buffer.byteLength(extension)
  let stem = ''
  for (const character of basename(filePath).replace(/\.chromatics$/i, '')) {
    const bytes = Buffer.byteLength(character)
    if (bytes > remaining) break
    stem += character
    remaining -= bytes
  }
  return `${prefix}${stem || 'project'}${extension}`
}
