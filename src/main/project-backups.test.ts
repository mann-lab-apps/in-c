import { mkdtemp, readFile, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { platform, tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import { createScore } from '../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { NativeProjectBackupStore } from './project-backups'
import { sameFileStat } from './file-revision'

vi.mock('../project/schema', { spy: true })
vi.mock('node:os', { spy: true })
vi.mock('./file-revision', { spy: true })

describe('native backup discovery', () => {
  it('discovers previous saves, flags corrupt files and recovers without changing the source', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chromatics-backups-'))
    try {
      const directory = join(root, 'backups')
      const store = new NativeProjectBackupStore(() => directory)
      expect(await store.list()).toEqual([])
      const source = join(root, 'score.chromatics')
      const contents = encodeNativeProject(createNativeProject(createScore({ title: 'Backup title' })))
      await writeFile(source, contents)
      await store.create(source)
      await writeFile(source, 'damaged original')
      await writeFile(join(directory, 'broken.chromatics'), '{broken')
      await writeFile(join(directory, 'partial.chromatics.tmp'), contents)
      const entries = await store.list()
      expect(entries).toHaveLength(2)
      expect(entries.find(entry => entry.id === 'broken.chromatics')?.error).toBeTruthy()
      const backup = entries.find(entry => entry.title === 'Backup title')!
      expect(decodeNativeProject(await store.read(backup.id)).score.title).toBe('Backup title')
      expect(await readFile(source, 'utf8')).toBe('damaged original')
      await expect(store.read('broken.chromatics')).rejects.toThrow()
      await expect(store.read('../score.chromatics')).rejects.toThrow('listed')
      await expect(new NativeProjectBackupStore(() => directory).read(backup.id)).rejects.toThrow('listed')
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('revalidates selection after listing and refuses symlink substitution', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chromatics-backups-'))
    try {
      const file = join(root, 'backup.chromatics')
      await writeFile(file, encodeNativeProject(createNativeProject(createScore())))
      const store = new NativeProjectBackupStore(() => root)
      await store.list()
      await writeFile(file, JSON.stringify({ format: 'chromatics-project', version: 100 }))
      await expect(store.read('backup.chromatics')).rejects.toThrow(/Unsupported/)
      await rm(file)
      await symlink(join(root, 'outside'), file)
      await expect(store.read('backup.chromatics')).rejects.toThrow()
      expect(await store.list()).toEqual([])
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('reuses the title of an unchanged backup on reopen and validates its contents again on restore', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chromatics-backups-'))
    try {
      const id = 'backup.chromatics'
      await writeFile(join(root, id), encodeNativeProject(createNativeProject(createScore())))
      const store = new NativeProjectBackupStore(() => root)
      const first = await store.list()
      const decode = vi.mocked(decodeNativeProject)
      decode.mockClear()

      expect(await store.list()).toEqual(first)
      expect(decode).not.toHaveBeenCalled()
      await store.read(id)
      expect(decode).toHaveBeenCalledOnce()
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('refreshes edits and replacements with a preserved modification time and drops removed entries', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chromatics-backups-'))
    try {
      const id = 'backup.chromatics'
      const file = join(root, id)
      const time = new Date('2026-11-30T06:00:00.000Z')
      const contents = (title: string) => encodeNativeProject(createNativeProject(createScore({ title })))
      await writeFile(file, contents('First'))
      await utimes(file, time, time)
      const store = new NativeProjectBackupStore(() => root)
      expect(await store.list()).toMatchObject([{ title: 'First', updatedAt: time.toISOString() }])

      await writeFile(file, contents('Other'))
      await utimes(file, time, time)
      expect(await store.list()).toMatchObject([{ title: 'Other', updatedAt: time.toISOString() }])

      const replacement = join(root, 'replacement.tmp')
      await writeFile(replacement, contents('Third'))
      await utimes(replacement, time, time)
      await rename(replacement, file)
      expect(await store.list()).toMatchObject([{ title: 'Third', updatedAt: time.toISOString() }])

      await rm(file)
      expect(await store.list()).toEqual([])
      await expect(store.read(id)).rejects.toThrow('listed')
      await writeFile(file, contents('Fresh'))
      await utimes(file, time, time)
      expect(await store.list()).toMatchObject([{ title: 'Fresh', updatedAt: time.toISOString() }])
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('checks Windows backup contents when edits are indistinguishable by file stats', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chromatics-backups-'))
    const file = join(root, 'backup.chromatics')
    const store = new NativeProjectBackupStore(() => root)
    const original = encodeNativeProject(createNativeProject(createScore({ title: 'First' })))
    const edited = original.replace('First', 'Other')
    vi.mocked(platform).mockReturnValue('win32')
    vi.mocked(sameFileStat).mockReturnValue(true)
    try {
      await writeFile(file, original)
      expect(await store.list()).toMatchObject([{ title: 'First' }])
      vi.mocked(decodeNativeProject).mockClear()
      expect(await store.list()).toMatchObject([{ title: 'First' }])
      expect(decodeNativeProject).not.toHaveBeenCalled()
      await writeFile(file, edited)
      expect(await store.list()).toMatchObject([{ title: 'Other' }])
      await writeFile(file, '{'.padEnd(edited.length, ' '))
      const [broken] = await store.list()
      expect(broken.title).toBeUndefined()
      expect(broken.error).toBeTruthy()
    } finally {
      vi.mocked(platform).mockReset()
      vi.mocked(sameFileStat).mockReset()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('diagnoses a corrupted cached backup and rechecks it after repair', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chromatics-backups-'))
    try {
      const id = 'backup.chromatics'
      const file = join(root, id)
      const valid = encodeNativeProject(createNativeProject(createScore({ title: 'Restored' })))
      await writeFile(file, valid)
      const store = new NativeProjectBackupStore(() => root)
      await store.list()
      await writeFile(file, '{'.padEnd(valid.length, ' '))
      await expect(store.read(id)).rejects.toThrow()
      const [broken] = await store.list()
      expect(broken.error).toBeTruthy()
      expect(broken.title).toBeUndefined()

      await writeFile(file, valid)
      expect(await store.list()).toMatchObject([{ title: 'Restored' }])
      expect(await store.read(id)).toBe(valid)
    } finally { await rm(root, { recursive: true, force: true }) }
  })
})
