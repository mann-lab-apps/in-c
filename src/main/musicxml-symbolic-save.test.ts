import { chmod, copyFile, lstat, mkdtemp, readFile, readdir, readlink, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import * as outputTarget from './output-file-target'
import { MusicXmlFileSession } from './musicxml-files'
import { decodeMusicXmlFile, encodeMusicXmlFile } from '../musicxml/container'

const afterOwnedRead = vi.hoisted(() => ({ run: undefined as ((file: unknown) => Promise<void>) | undefined }))
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...fs,
    open: async (...args: Parameters<typeof fs.open>) => {
      const handle = await fs.open(...args)
      if (args[1] === 'r' && afterOwnedRead.run) {
        const readFile = handle.readFile.bind(handle)
        handle.readFile = (async () => {
          const bytes = await readFile()
          await afterOwnedRead.run?.(args[0])
          return bytes
        }) as typeof handle.readFile
      }
      return handle
    }
  }
})

const first = '<score-partwise><work><work-title>Before</work-title></work></score-partwise>'
const next = first.replace('Before', 'After')

it.skipIf(process.platform === 'win32').each(
  ['musicxml', 'mxl'].flatMap(ext => (['save', 'exportCopy'] as const).map(operation => ({ ext, operation })))
)('creates a dangling $ext target during $operation without replacing the selected link', async ({ ext, operation }) => {
  const folder = await mkdtemp(join(tmpdir(), 'studio-xml-dangling-link-'))
  const target = join(folder, `future.${ext}`), selected = join(folder, `selected.${ext}`)
  const backedUp: string[] = []
  const session = new MusicXmlFileSession(async path => {
    try { await readFile(path); backedUp.push(path) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  })
  try {
    await symlink(`future.${ext}`, selected)
    await writeFile(join(folder, 'neighbor'), 'keep neighbor')
    if (operation === 'save') session.authorizeSave(selected)
    await session[operation](selected, next)
    expect((await lstat(selected)).isSymbolicLink()).toBe(true)
    expect(await readlink(selected)).toBe(`future.${ext}`)
    expect(decodeMusicXmlFile(await readFile(target), selected)).toBe(next)
    expect(await readFile(selected)).toEqual(await readFile(target))
    expect(backedUp).toHaveLength(0)
    expect(await readFile(join(folder, 'neighbor'), 'utf8')).toBe('keep neighbor')
    expect((await readdir(folder)).sort()).toEqual(['neighbor', `future.${ext}`, `selected.${ext}`].sort())
    if (operation === 'exportCopy') await expect(session.save(selected, first)).rejects.toThrow(/대화상자/)
    else await expect(session.exportCopy(target, first)).rejects.toThrow(/원본/)
  } finally { await rm(folder, { recursive: true, force: true }) }
})

it.skipIf(process.platform === 'win32').each(['save', 'exportCopy'] as const)(
  'rejects a cyclic selected link during %s without touching either link or neighbors', async operation => {
    const folder = await mkdtemp(join(tmpdir(), 'studio-xml-cyclic-link-'))
    const a = join(folder, 'a.musicxml'), b = join(folder, 'b.musicxml')
    const backedUp: string[] = []
    const session = new MusicXmlFileSession(async path => { backedUp.push(path) })
    try {
      await symlink('b.musicxml', a)
      await symlink('a.musicxml', b)
      await writeFile(join(folder, 'neighbor'), 'keep neighbor')
      if (operation === 'save') session.authorizeSave(a)
      await expect(session[operation](a, next)).rejects.toMatchObject({ code: 'ELOOP' })
      expect(await readlink(a)).toBe('b.musicxml')
      expect(await readlink(b)).toBe('a.musicxml')
      expect(backedUp).toHaveLength(0)
      expect(await readFile(join(folder, 'neighbor'), 'utf8')).toBe('keep neighbor')
      expect((await readdir(folder)).sort()).toEqual(['a.musicxml', 'b.musicxml', 'neighbor'])
    } finally { await rm(folder, { recursive: true, force: true }) }
  }
)

it.skipIf(process.platform === 'win32').each(['musicxml', 'mxl'])(
  'saves through an opened %s symbolic link while preserving the link, target permissions and original-copy protection', async ext => {
    const folder = await mkdtemp(join(tmpdir(), 'studio-xml-selected-link-'))
    const target = join(folder, `original.${ext}`), selected = join(folder, `selected.${ext}`), backup = join(folder, 'previous')
    const backups: string[] = []
    const session = new MusicXmlFileSession(async path => { backups.push(path); await copyFile(path, backup) })
    try {
      await writeFile(target, encodeMusicXmlFile(first, target))
      await chmod(target, 0o640)
      const original = await readFile(target)
      await writeFile(join(folder, 'neighbor'), 'keep neighbor')
      await symlink(`original.${ext}`, selected)
      expect(await session.open(selected)).toBe(first)
      await session.save(selected, next)
      expect((await lstat(selected)).isSymbolicLink()).toBe(true)
      expect(await readlink(selected)).toBe(`original.${ext}`)
      expect(await session.open(target)).toBe(next)
      expect(await session.open(selected)).toBe(next)
      expect((await stat(target)).mode & 0o777).toBe(0o640)
      expect(backups).toEqual([await realpath(target)])
      expect(await readFile(backup)).toEqual(original)
      for (const path of [target, selected]) await expect(session.exportCopy(path, first)).rejects.toThrow(/원본/)
      expect(await readFile(join(folder, 'neighbor'), 'utf8')).toBe('keep neighbor')
      expect((await readdir(folder)).sort()).toEqual(['neighbor', `original.${ext}`, 'previous', `selected.${ext}`].sort())
    } finally { await rm(folder, { recursive: true, force: true }) }
  }
)

it.skipIf(process.platform === 'win32').each(['musicxml', 'mxl'])(
  'keeps the selected %s encoding when the symbolic target has an unrelated filename', async ext => {
    const folder = await mkdtemp(join(tmpdir(), 'studio-xml-link-format-'))
    const target = join(folder, 'actual-score.data'), selected = join(folder, `selected.${ext}`)
    const session = new MusicXmlFileSession(async () => {})
    try {
      await writeFile(target, encodeMusicXmlFile(first, selected))
      await symlink('actual-score.data', selected)
      expect(await session.open(selected)).toBe(first)
      await session.save(selected, next)
      expect((await lstat(selected)).isSymbolicLink()).toBe(true)
      const bytes = await readFile(target)
      expect(bytes.subarray(0, 2).toString()).toBe(ext === 'mxl' ? 'PK' : next.slice(0, 2))
      expect(decodeMusicXmlFile(bytes, selected)).toBe(next)
      expect(await session.open(selected)).toBe(next)
    } finally { await rm(folder, { recursive: true, force: true }) }
  }
)

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0).each(['musicxml', 'mxl'])(
  'keeps a read-only %s target and symbolic link on failure, then retries through the same selected path', async ext => {
    const folder = await mkdtemp(join(tmpdir(), 'studio-xml-readonly-link-'))
    const target = join(folder, `original.${ext}`), selected = join(folder, `selected.${ext}`)
    const backups: Buffer[] = []
    const session = new MusicXmlFileSession(async path => { backups.push(await readFile(path)) })
    try {
      await writeFile(target, encodeMusicXmlFile(first, target))
      const original = await readFile(target)
      await symlink(`original.${ext}`, selected)
      await session.open(selected)
      await chmod(target, 0o444)
      await expect(session.save(selected, next)).rejects.toMatchObject({ code: 'EACCES' })
      expect(await readFile(target)).toEqual(original)
      expect((await lstat(selected)).isSymbolicLink()).toBe(true)
      expect((await stat(target)).mode & 0o777).toBe(0o444)
      expect(backups).toHaveLength(0)
      await chmod(target, 0o600)
      await session.save(selected, next)
      expect((await lstat(selected)).isSymbolicLink()).toBe(true)
      expect(await readlink(selected)).toBe(`original.${ext}`)
      expect(await session.open(target)).toBe(next)
      expect(backups).toEqual([original])
      expect((await stat(target)).mode & 0o777).toBe(0o600)
      expect((await readdir(folder)).sort()).toEqual([`original.${ext}`, `selected.${ext}`].sort())
    } finally { await rm(folder, { recursive: true, force: true }) }
  }
)

it.skipIf(process.platform === 'win32').each(['musicxml', 'mxl'])(
  'updates an unrelated %s copy destination through its symbolic link without authorizing it as a primary document', async ext => {
    const folder = await mkdtemp(join(tmpdir(), 'studio-xml-copy-link-'))
    const source = join(folder, `source.${ext}`), target = join(folder, `copy.${ext}`), selected = join(folder, `chosen.${ext}`)
    const session = new MusicXmlFileSession(async () => {})
    try {
      await writeFile(source, encodeMusicXmlFile(first, source))
      await writeFile(target, encodeMusicXmlFile(first, target))
      const original = await readFile(source)
      await symlink(`copy.${ext}`, selected)
      await session.open(source)
      await session.exportCopy(selected, next)
      expect((await lstat(selected)).isSymbolicLink()).toBe(true)
      expect(await readlink(selected)).toBe(`copy.${ext}`)
      expect(decodeMusicXmlFile(await readFile(target), target)).toBe(next)
      expect(await readFile(source)).toEqual(original)
      await expect(session.save(selected, first)).rejects.toThrow(/대화상자/)
      await expect(session.exportCopy(source, next)).rejects.toThrow(/원본/)
    } finally { await rm(folder, { recursive: true, force: true }) }
  }
)


it.each(['musicxml', 'mxl'])('rejects a %s copy if the selected output no longer resolves to the checked destination', async ext => {
  const folder = await mkdtemp(join(tmpdir(), 'studio-copy-destination-'))
  const source = join(folder, `source.${ext}`)
  const chosen = join(folder, `chosen.${ext}`)
  const retry = join(folder, `retry.${ext}`)
  const normalizedSource = join(await realpath(folder), `source.${ext}`)
  const checked = join(await realpath(folder), `checked.${ext}`)
  const oldSource = Buffer.from(encodeMusicXmlFile(first, source))
  const session = new MusicXmlFileSession(async () => {})
  try {
    await writeFile(source, oldSource)
    await session.open(source)

    const resolveTarget = outputTarget.resolveOutputFileTarget
    let sourceChecked = false
    const resolution = vi.spyOn(outputTarget, 'resolveOutputFileTarget').mockImplementation(async filePath => {
      if (filePath === source) sourceChecked = true
      if (filePath === chosen) return sourceChecked ? normalizedSource : checked
      return resolveTarget(filePath)
    })
    try {
      await expect(session.exportCopy(chosen, next)).rejects.toThrow(/changed on disk/)
      expect(await readFile(source)).toEqual(oldSource)
      expect((await readdir(folder)).sort()).toEqual([`source.${ext}`])
    } finally {
      resolution.mockRestore()
    }

    await session.exportCopy(retry, next)
    expect(decodeMusicXmlFile(await readFile(retry), retry)).toBe(next)
    expect(await readFile(source)).toEqual(oldSource)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

it.skipIf(process.platform === 'win32').each(
  ['musicxml', 'mxl'].flatMap(ext => (['during open', 'after open'] as const).map(when => ({ ext, when })))
)('keeps the opened $ext destination protected when its source link is redirected $when', async ({ ext, when }) => {
    const folder = await mkdtemp(join(tmpdir(), 'studio-copy-opened-project-'))
    const source = join(folder, `original.${ext}`)
    const selected = join(folder, `opened.${ext}`)
    const newer = join(folder, `moved-selection.${ext}`)
    const retry = join(folder, `retry.${ext}`)
    const session = new MusicXmlFileSession(async () => {})
    try {
      const original = Buffer.from(encodeMusicXmlFile(first, source))
      const newerBytes = Buffer.from(encodeMusicXmlFile(first.replace('Before', 'Other score'), newer))
      await writeFile(source, original)
      await writeFile(newer, newerBytes)
      await symlink(`original.${ext}`, selected)
      const redirect = async () => {
        await rm(selected)
        await symlink(`moved-selection.${ext}`, selected)
      }
      const resolvedSource = await realpath(source)
      if (when === 'during open') {
        afterOwnedRead.run = async file => {
          if (file !== selected && file !== resolvedSource) return
          afterOwnedRead.run = undefined
          await redirect()
        }
      }
      expect(await session.open(selected)).toBe(first)
      if (when === 'after open') await redirect()
      expect(await readlink(selected)).toBe(`moved-selection.${ext}`)

      await expect(session.exportCopy(source, next)).rejects.toThrow(/원본 악보/)
      expect(await readFile(source)).toEqual(original)
      expect(await readFile(newer)).toEqual(newerBytes)
      await session.exportCopy(retry, next)
      expect(decodeMusicXmlFile(await readFile(retry), retry)).toBe(next)
    } finally {
      afterOwnedRead.run = undefined
      await rm(folder, {recursive:true, force:true})
    }
  })
