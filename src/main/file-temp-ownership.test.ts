import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { serializeMusicXml } from '../musicxml'
import { decodeMusicXmlFile, encodeMusicXmlFile } from '../musicxml/container'
import { decodeNativeProject, encodeNativeProject } from '../project/schema'
import { createPartSpanResetFixture } from '../testing/part-span-reset-fixture'
import { AutosaveFileStore } from './autosave-files'
import { MusicXmlFileSession } from './musicxml-files'
import { NativeProjectBackupStore } from './project-backups'
import { NativeProjectFileSession } from './project-files'
import { RecentFileStore } from './recent-files'

const replacement = vi.hoisted(() => ({
  target: undefined as string | undefined,
  targetDirectory: undefined as string | undefined,
  movedFrom: undefined as string | undefined,
  failedCommit: false
}))

vi.mock('node:fs/promises', async importOriginal => {
  const real = await importOriginal<typeof fs>()
  return {
    ...real,
    rename: async (from: string, to: string) => {
      if (to !== replacement.target && dirname(to) !== replacement.targetDirectory) {
        return real.rename(from, to)
      }
      replacement.target = undefined
      replacement.targetDirectory = undefined
      replacement.movedFrom = from
      if (replacement.failedCommit) await real.rm(from)
      else await real.rename(from, to)
      await real.mkdir(from)
      if (replacement.failedCommit) throw Object.assign(new Error('Injected commit error'), { code: 'EIO' })
    }
  }
})

let directory: string | undefined
afterEach(async () => {
  replacement.target = undefined
  replacement.targetDirectory = undefined
  replacement.movedFrom = undefined
  replacement.failedCommit = false
  if (directory) await fs.rm(directory, { recursive: true, force: true })
})

it.each(['chromatics', 'musicxml', 'mxl'] as const)(
  'returns a committed %s save and allows a retry when its previous temporary path is reused',
  async extension => {
    directory = await fs.mkdtemp(join(tmpdir(), 'studio-file-temp-ownership-'))
    const file = join(await fs.realpath(directory), 'owned.' + extension)
    const project = createPartSpanResetFixture()
    const edited = { ...project, score: { ...project.score, title: 'First saved edit' } }
    const later = { ...project, score: { ...project.score, title: 'Second saved edit' } }
    const native = extension === 'chromatics'
    if (native) await fs.writeFile(file, encodeNativeProject(project))
    else await fs.writeFile(file, encodeMusicXmlFile(serializeMusicXml(project.score), file))
    const nativeFiles = new NativeProjectFileSession(async () => {})
    const musicXmlFiles = new MusicXmlFileSession(async () => {})
    const session = native ? nativeFiles : musicXmlFiles
    const original = await session.openSnapshot(file)
    const save = (snapshot: typeof project, expected: string) => native
      ? nativeFiles.save(file, snapshot, expected)
      : musicXmlFiles.save(file, serializeMusicXml(snapshot.score), expected)
    const expectOnDisk = async (snapshot: typeof project) => {
      const content = await fs.readFile(file)
      if (native) expect(decodeNativeProject(content.toString()).score.title).toBe(snapshot.score.title)
      else expect(decodeMusicXmlFile(content, file)).toBe(serializeMusicXml(snapshot.score))
    }

    replacement.target = file
    const first = await save(edited, original.revision)
    expect(first).not.toBe(original.revision)
    await expectOnDisk(edited)
    expect(replacement.movedFrom).toBeDefined()
    expect((await fs.stat(replacement.movedFrom!)).isDirectory()).toBe(true)

    await expect(save(later, first)).resolves.not.toBe(first)
    await expectOnDisk(later)
  }
)

it('returns the committed recovery and writes the next edit if the previous temporary name is reused', async () => {
  directory = await fs.mkdtemp(join(tmpdir(), 'studio-recovery-temp-ownership-'))
  const file = join(await fs.realpath(directory), 'recovery.json')
  const store = new AutosaveFileStore(() => file)
  const project = createPartSpanResetFixture()
  const metadata = { title: project.score.title, updatedAt: '2026-12-04T00:00:00Z', version: 'test' }
  replacement.target = file
  await expect(store.write({ score: project.score, project, metadata })).resolves.toEqual(metadata)
  expect((await fs.stat(replacement.movedFrom!)).isDirectory()).toBe(true)
  expect((await store.read())?.score).toEqual(project.score)

  const edited = { ...project, score: { ...project.score, title: 'Later recovery' } }
  await store.write({ score: edited.score, project: edited, metadata })
  expect((await store.read())?.score).toEqual(edited.score)
})

it('returns the committed recent list when adding and removing a file', async () => {
  directory = await fs.mkdtemp(join(tmpdir(), 'studio-recent-temp-ownership-'))
  const file = join(await fs.realpath(directory), 'recent-musicxml.json')
  const store = new RecentFileStore(() => file)
  const filePath = join(directory, 'owned.chromatics')
  const recent = { fileName: 'owned.chromatics', filePath, format: 'native' as const }

  replacement.target = file
  await expect(store.add(recent)).resolves.toEqual([expect.objectContaining(recent)])
  expect((await fs.stat(replacement.movedFrom!)).isDirectory()).toBe(true)
  await expect(store.list()).resolves.toEqual([expect.objectContaining(recent)])

  replacement.target = file
  await expect(store.remove(filePath)).resolves.toEqual([])
  expect((await fs.stat(replacement.movedFrom!)).isDirectory()).toBe(true)
  await expect(store.list()).resolves.toEqual([])
})

it('keeps the committed Native backup readable before replacing the primary document', async () => {
  directory = await fs.mkdtemp(join(tmpdir(), 'studio-backup-temp-ownership-'))
  const root = await fs.realpath(directory)
  const file = join(root, 'owned.chromatics')
  const backupDirectory = join(root, 'backups')
  const store = new NativeProjectBackupStore(() => backupDirectory)
  const session = new NativeProjectFileSession(path => store.create(path))
  const project = createPartSpanResetFixture()
  const next = { ...project, score: { ...project.score, title: 'Saved after backup' } }
  await fs.writeFile(file, encodeNativeProject(project))
  const original = await session.openSnapshot(file)

  replacement.targetDirectory = backupDirectory
  await expect(session.save(file, next, original.revision)).resolves.not.toBe(original.revision)
  const [backup] = await store.list()
  expect(decodeNativeProject(await store.read(backup.id)).score).toEqual(project.score)
  expect((await fs.stat(replacement.movedFrom!)).isDirectory()).toBe(true)
  expect((await session.openSnapshot(file)).project.score).toEqual(next.score)
})

it.each(['chromatics', 'musicxml'] as const)(
  'preserves the %s commit error when temporary cleanup also fails',
  async extension => {
    directory = await fs.mkdtemp(join(tmpdir(), 'studio-failed-commit-and-cleanup-'))
    const file = join(await fs.realpath(directory), 'owned.' + extension)
    const project = createPartSpanResetFixture()
    const changed = { ...project, score: { ...project.score, title: 'Edit still in memory' } }
    const native = extension === 'chromatics'
    const nativeFiles = new NativeProjectFileSession(async () => {})
    const musicXmlFiles = new MusicXmlFileSession(async () => {})
    const original = native ? encodeNativeProject(project) : serializeMusicXml(project.score)
    await fs.writeFile(file, original)
    const { revision } = await (native ? nativeFiles : musicXmlFiles).openSnapshot(file)
    const save = () => native
      ? nativeFiles.save(file, changed, revision)
      : musicXmlFiles.save(file, serializeMusicXml(changed.score), revision)

    replacement.target = file
    replacement.failedCommit = true
    await expect(save()).rejects.toMatchObject({ code: 'EIO' })
    expect(await fs.readFile(file, 'utf8')).toBe(original)
    expect((await fs.stat(replacement.movedFrom!)).isDirectory()).toBe(true)

    await expect(save()).resolves.not.toBe(revision)
  }
)
