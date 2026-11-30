import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { stat } from 'node:fs/promises'

export function fileRevision(contents: string): string {
  return createHash('sha256').update(contents).digest('hex')
}

export async function readSaveTarget(filePath: string): Promise<BigIntStats | undefined> {
  try {
    return await stat(filePath, { bigint: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return undefined
  }
}

export async function assertSaveTargetUnchanged(
  filePath: string, before: BigIntStats | undefined, conflictMessage: string
): Promise<void> {
  if (!sameFileStat(await readSaveTarget(filePath), before)) {
    throw new Error(conflictMessage)
  }
}

export function sameFileStat(first: BigIntStats | undefined, second: BigIntStats | undefined): boolean {
  return first?.dev === second?.dev && first?.ino === second?.ino &&
    first?.size === second?.size && first?.mtimeNs === second?.mtimeNs && first?.ctimeNs === second?.ctimeNs
}
