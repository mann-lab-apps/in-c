import { access, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { replaceFromTemporary, writeAndSync } from './file-operations'
import { resolveOutputFileTarget } from './output-file-target'

export async function saveBinaryExport(filePath: string, bytes: Uint8Array): Promise<void> {
  const snapshot = Buffer.from(bytes)
  const target = await resolveOutputFileTarget(filePath)
  let mode = 0o666 & ~process.umask()
  try {
    const existing = await stat(target)
    if (!existing.isFile()) throw Object.assign(new Error('출력 위치에 일반 파일을 선택해 주세요.'), { code: 'EISDIR' })
    await access(target, constants.W_OK)
    mode = existing.mode & 0o777
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  // Keep partial bytes private, in the destination filesystem, until complete.
  // A fixed-length temporary name also supports maximum-length selected names.
  const temporary = join(dirname(target), `.studio-export-${randomUUID()}.tmp`)
  await replaceFromTemporary(temporary, target, handle => writeAndSync(handle, snapshot, mode))
}
