import { open, rename, rm, type FileHandle } from 'node:fs/promises'

// Each session owns its queue. A failed operation rejects its caller only.
export function createFileQueue() {
  let pending = Promise.resolve()
  return function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation)
    pending = result.then(() => {}, () => {})
    return result
  }
}

// Keep the temporary path on the destination volume. A failed exclusive
// open never gives us a file to clean up. A successful rename ends ownership.
export async function replaceFromTemporary(
  temporary: string,
  target: string,
  write: (handle: FileHandle) => Promise<void>,
  commit: (from: string, to: string) => Promise<void> = rename
): Promise<void> {
  const handle = await open(temporary, 'wx', 0o600)
  try {
    try {
      await write(handle)
    } finally {
      await handle.close()
    }
    await commit(temporary, target)
  } catch (error) {
    // Do not obscure the write or commit error with a second cleanup error.
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

export async function writeAndSync(handle: FileHandle, contents: string | Uint8Array, mode?: number): Promise<void> {
  await handle.writeFile(contents)
  if (mode !== undefined) await handle.chmod(mode)
  await handle.sync()
}
