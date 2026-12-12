import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { resolveOutputFileTarget } from './output-file-target'

export function fileRevision(contents: string): string {
  return createHash('sha256').update(contents).digest('hex')
}

export function unreadableSaveTargetConflict(message: string, cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : String(cause)
  return new Error(`${message} ${detail}`, { cause })
}

export async function readSaveTarget(filePath: string): Promise<BigIntStats | undefined> {
  try {
    // Inspect the entry being replaced, including a dangling symbolic link.
    return await lstat(filePath, { bigint: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return undefined
  }
}

export async function assertSaveTargetUnchanged(
  filePath: string, targetPath: string, before: BigIntStats | undefined, conflictMessage: string
): Promise<void> {
  if (filePath !== targetPath && await resolveOutputFileTarget(filePath) !== targetPath) {
    throw new Error(conflictMessage)
  }
  const current = await readSaveTarget(targetPath)
  if (current?.isSymbolicLink() || !sameFileStat(current, before)) {
    throw new Error(conflictMessage)
  }
}

export function sameFileStat(first: BigIntStats | undefined, second: BigIntStats | undefined): boolean {
  return first?.dev === second?.dev && first?.ino === second?.ino &&
    first?.size === second?.size && first?.mtimeNs === second?.mtimeNs && first?.ctimeNs === second?.ctimeNs
}
