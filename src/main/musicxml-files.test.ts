import { chmod, copyFile, link, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import { MusicXmlFileSession } from './musicxml-files'
import { AutosaveFileStore } from './autosave-files'
import { encodeMusicXmlFile } from '../musicxml/container'

describe('MusicXML save session', () => {
  it('exports to an unused path without waiting for a recovery identity lookup', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'studio-xml-new-export-'))
    const target = join(directory, 'copy.musicxml')
    const xml = '<score-partwise version="4.0"/>'
    const recovery = new AutosaveFileStore(() => join(directory, 'recovery.json'))
    const pending = vi.spyOn(recovery, 'pendingMusicXmlReplacementId').mockRejectedValue(new Error('Queued recovery lookup'))
    try {
      const session = new MusicXmlFileSession(async () => {}, recovery)
      await session.exportCopy(target, xml, { path: join(directory, 'original.musicxml'), fileId: '4:12:1732300624000000000' })
      expect(await readFile(target, 'utf8')).toBe(xml)
      expect(pending).not.toHaveBeenCalled()
    } finally {
      pending.mockRestore()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each(['musicxml', 'mxl'])('protects the recovered %s original after saving to a new path', async extension => {
    const directory = await mkdtemp(join(tmpdir(), 'studio-xml-recovered-original-'))
    const original = join(directory, `original.${extension}`)
    const moved = join(directory, `moved.${extension}`)
    const copy = join(directory, `copy.${extension}`)
    const distinct = join(directory, `export.${extension}`)
    const source = '<score-partwise><work><work-title>Original</work-title></work></score-partwise>'
    const edited = source.replace('Original', 'Recovered')
    try {
      const originalBytes = Buffer.from(encodeMusicXmlFile(source, original))
      await writeFile(original, originalBytes)
      const firstSession = new MusicXmlFileSession(async () => {})
      const { origin } = await firstSession.openSnapshot(original)
      const protectedPath = origin.fileId ? moved : original
      if (origin.fileId) await rename(original, moved)

      const recovered = new MusicXmlFileSession(async () => {})
      recovered.authorizeSave(copy)
      const saved = await recovered.saveSnapshot(copy, edited, undefined, origin)

      await expect(recovered.exportCopy(protectedPath, edited, saved.origin)).rejects.toThrow(/원본 악보/)
      expect(await readFile(protectedPath)).toEqual(originalBytes)
      await recovered.exportCopy(distinct, edited, saved.origin)
      expect(await recovered.open(distinct)).toBe(edited)

      const reopened = await recovered.openSnapshot(protectedPath)
      await recovered.saveSnapshot(protectedPath, edited, reopened.revision)
      expect(await recovered.open(protectedPath)).toBe(edited)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each(['before save', 'after save', 'another document'] as const)(
    'tracks the replaced MXL identity for recovery written %s before the save reply reaches the editor',
    async (ordering) => {
      const directory = await mkdtemp(join(tmpdir(), 'studio-xml-pending-save-'))
      const file = join(directory, 'score.mxl')
      const other = join(directory, 'other.mxl')
      const moved = join(directory, 'moved.mxl')
      const recovery = join(directory, 'recovery.json')
      const store = new AutosaveFileStore(() => recovery)
      const session = new MusicXmlFileSession(async () => {}, store)
      const xml = '<score-partwise version="4.0"/>'
      const edited = '<score-partwise version="3.1"/>'
      try {
        await writeFile(file, encodeMusicXmlFile(xml, file))
        await writeFile(other, encodeMusicXmlFile(xml, other))
        const opened = await session.openSnapshot(file)
        const original = ordering === 'another document' ? await session.openSnapshot(other) : opened
        const snapshot = { score: { title: 'Newer local edit' }, musicXmlOrigin: original.origin,
          metadata: { title: 'Newer local edit', updatedAt: '2026-12-07', version: 'test' } }
        if (ordering !== 'after save') await store.write(snapshot)
        const saved = await session.saveSnapshot(file, edited, opened.revision)
        if (ordering === 'after save') await store.write(snapshot)
        const reopened = await new AutosaveFileStore(() => recovery).read()
        expect(reopened?.score).toEqual(snapshot.score)
        expect(reopened?.musicXmlOrigin).toEqual(ordering === 'another document' ? original.origin : saved.origin)
        expect((await readdir(directory)).filter(name => name.startsWith('.autosave-replacement-'))).toEqual([])
        if (ordering !== 'another document' && saved.origin.fileId) {
          const written = await readFile(file)
          await rename(file, moved)
          const fresh = new MusicXmlFileSession(async () => {})
          await expect(fresh.exportCopy(moved, xml, reopened?.musicXmlOrigin)).rejects.toThrow(/원본 악보/)
          expect(await readFile(moved)).toEqual(written)
        }
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }
  )

  it.each(['before rename', 'after rename'] as const)(
    'guards a saved MXL after a process stops %s with the prior recovery record',
    async (boundary) => {
      const directory = await mkdtemp(join(tmpdir(), 'studio-xml-interrupted-rename-'))
      const file = join(directory, 'score.mxl')
      const prepared = join(directory, 'prepared.mxl')
      const moved = join(directory, 'moved.mxl')
      const hardAlias = join(directory, 'original-alias.mxl')
      const distinct = join(directory, 'independent.mxl')
      const recoveryPath = join(directory, 'recovery.json')
      const recovery = new AutosaveFileStore(() => recoveryPath)
      const session = new MusicXmlFileSession(async () => {})
      const xml = '<score-partwise version="4.0"/>'
      const pendingXml = '<score-partwise version="3.1"/>'
      const newerXml = '<score-partwise version="4.0"><work><work-title>Recovered</work-title></work></score-partwise>'
      try {
        await writeFile(file, encodeMusicXmlFile(xml, file))
        await writeFile(prepared, encodeMusicXmlFile(pendingXml, prepared))
        const { origin } = await session.openSnapshot(file)
        const preparedId = (await session.openSnapshot(prepared)).origin.fileId
        // A filesystem without creation time cannot distinguish a reused inode.
        if (!origin.fileId || !preparedId) return
        await link(file, hardAlias)
        await recovery.write({ score: { title: 'latest' }, musicXmlOrigin: origin,
          metadata: { title: 'latest', updatedAt: '2026-12-07', version: 'test' } })
        await recovery.prepareMusicXmlReplacement(origin, { path: origin.path, fileId: preparedId })
        if (boundary === 'after rename') await rename(prepared, file)
        await rename(file, moved)
        const originalBytes = await readFile(moved)
        await writeFile(distinct, originalBytes)

        const freshStore = new AutosaveFileStore(() => recoveryPath)
        const recovered = await freshStore.read()
        expect(recovered?.musicXmlOrigin).toEqual(origin)
        const reopened = new MusicXmlFileSession(async () => {}, freshStore)
        await expect(reopened.exportCopy(moved, newerXml, recovered?.musicXmlOrigin)).rejects.toThrow(/원본 악보/)
        reopened.authorizeSave(hardAlias)
        await expect(reopened.saveSnapshot(hardAlias, newerXml, undefined, recovered?.musicXmlOrigin)).rejects.toThrow(/원본 악보/)
        await reopened.exportCopy(distinct, newerXml, recovered?.musicXmlOrigin)
        expect(await reopened.open(distinct)).toBe(newerXml)
        expect(await readFile(moved)).toEqual(originalBytes)
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }
  )

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0).each(
    (['musicxml', 'mxl'] as const).flatMap(extension => (['save', 'exportCopy'] as const).map(operation => ({ extension, operation })))
  )('preserves a read-only $extension during $operation and retries without changing neighboring files', async ({ extension, operation }) => {
    const directory = await mkdtemp(join(tmpdir(), 'studio-xml-readonly-'))
    const target = join(directory, `score.${extension}`), backup = join(directory, 'previous-copy')
    const originalXml = '<score-partwise><work><work-title>Original</work-title></work></score-partwise>'
    const editedXml = originalXml.replace('Original', 'Writable retry')
    let backups = 0
    const session = new MusicXmlFileSession(async path => { backups++; await copyFile(path, backup) })
    try {
      await writeFile(target, encodeMusicXmlFile(originalXml, target))
      await writeFile(join(directory, 'neighbor.txt'), 'keep neighbor')
      const original = await readFile(target)
      if (operation === 'save') expect(await session.open(target)).toBe(originalXml)
      await chmod(target, 0o444)

      await expect(session[operation](target, editedXml)).rejects.toMatchObject({ code: 'EACCES' })
      expect(await readFile(target)).toEqual(original)
      expect((await stat(target)).mode & 0o777).toBe(0o444)
      expect(backups).toBe(0)
      expect((await readdir(directory)).sort()).toEqual(['neighbor.txt', `score.${extension}`])

      await chmod(target, 0o600)
      await session[operation](target, editedXml)
      expect(backups).toBe(1)
      expect(await readFile(backup)).toEqual(original)
      const fresh = new MusicXmlFileSession(async () => {})
      expect(await fresh.open(target)).toBe(editedXml)
      expect((await stat(target)).mode & 0o777).toBe(0o600)
      expect(await readFile(join(directory, 'neighbor.txt'), 'utf8')).toBe('keep neighbor')
      expect((await readdir(directory)).sort()).toEqual(['neighbor.txt', 'previous-copy', `score.${extension}`])
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it.each(['musicxml', 'mxl'])('exports to the same %s path after its first save fails', async extension => {
    const directory = await mkdtemp(join(tmpdir(), 'studio-xml-failed-first-save-'))
    const original = join(directory, `original.${extension}`)
    const target = join(directory, `copy.${extension}`)
    const xml = '<score-partwise><work><work-title>Original</work-title></work></score-partwise>'
    const edited = xml.replace('Original', 'Edited')
    let storageUnavailable = true
    const session = new MusicXmlFileSession(async () => {
      if (storageUnavailable) throw new Error('storage unavailable')
    })
    try {
      const originalBytes = Buffer.from(encodeMusicXmlFile(xml, original))
      await writeFile(original, originalBytes)
      await session.open(original)
      session.authorizeSave(target)
      await expect(session.save(target, edited)).rejects.toThrow('storage unavailable')
      await expect(readFile(target)).rejects.toMatchObject({ code: 'ENOENT' })

      storageUnavailable = false
      await session.exportCopy(target, edited)
      expect(await new MusicXmlFileSession(async () => {}).open(target)).toBe(edited)
      await expect(session.exportCopy(original, edited)).rejects.toThrow(/원본 악보/)
      expect(await readFile(original)).toEqual(originalBytes)

      await session.save(target, edited)
      await expect(session.exportCopy(target, xml)).rejects.toThrow(/원본 악보/)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('exports a copy without overwriting opened/saved originals or filesystem aliases', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-part-export-'))
    const source = join(directory, 'full.musicxml')
    const target = join(directory, 'part.mxl')
    const session = new MusicXmlFileSession(async () => {})
    const full = '<score-partwise><work><work-title>Full</work-title></work></score-partwise>'
    const part = full.replace('Full', 'Part')
    try {
      session.authorizeSave(source)
      await session.save(source, full)
      await symlink(source, join(directory, 'alias.musicxml'))
      await link(source, join(directory, 'hard.musicxml'))
      for (const path of [source, join(directory, '.', 'full.musicxml'), join(directory, 'alias.musicxml'), join(directory, 'hard.musicxml')]) {
        await expect(session.exportCopy(path, part)).rejects.toThrow(/원본/)
      }
      expect(await readFile(source, 'utf8')).toBe(full)
      await session.exportCopy(target, part)
      await session.exportCopy(target, part.replace('Part', 'Revised'))
      expect(await session.open(target)).toContain('Revised')
      expect(await session.open(source)).toBe(full)
      await expect(session.exportCopy(target, part)).rejects.toThrow(/원본/)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each(
    (['musicxml', 'mxl'] as const).flatMap(extension =>
      [false, true].map(reuseDirectoryName => ({ extension, reuseDirectoryName })))
  )('exports $extension after an original directory moves (reused name: $reuseDirectoryName)', async ({ extension, reuseDirectoryName }) => {
    const directory = await mkdtemp(join(tmpdir(), 'studio-xml-moved-folder-'))
    const oldDirectory = join(directory, 'earlier')
    const movedDirectory = join(directory, 'relocated')
    const earlier = join(oldDirectory, `earlier.${extension}`)
    const current = join(directory, `current.${extension}`)
    const copy = join(directory, `copy.${extension}`)
    const originalXml = '<score-partwise><work><work-title>Earlier</work-title></work></score-partwise>'
    const currentXml = originalXml.replace('Earlier', 'Current')
    const editedXml = currentXml.replace('Current', 'Edited')
    const session = new MusicXmlFileSession(async () => {})
    try {
      await mkdir(oldDirectory)
      await writeFile(earlier, encodeMusicXmlFile(originalXml, earlier))
      await writeFile(current, encodeMusicXmlFile(currentXml, current))
      const earlierBytes = await readFile(earlier)
      const currentBytes = await readFile(current)
      expect(await session.open(earlier)).toBe(originalXml)
      expect(await session.open(current)).toBe(currentXml)
      await rename(oldDirectory, movedDirectory)
      if (reuseDirectoryName) await writeFile(oldDirectory, 'new file at the previous directory name')

      await expect(session.exportCopy(current, editedXml)).rejects.toThrow(/원본/)
      await session.exportCopy(copy, editedXml)
      expect(await session.open(copy)).toBe(editedXml)
      expect(await readFile(current)).toEqual(currentBytes)
      if (reuseDirectoryName) expect(await readFile(oldDirectory, 'utf8')).toBe('new file at the previous directory name')
      expect(await readFile(join(movedDirectory, `earlier.${extension}`))).toEqual(earlierBytes)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each(
    (['musicxml', 'mxl'] as const).flatMap(extension =>
      (['opened', 'saved'] as const).map(operation => ({ extension, operation })))
  )('protects an $operation $extension after its directory moves', async ({ extension, operation }) => {
    const directory = await mkdtemp(join(tmpdir(), 'studio-xml-relocated-original-'))
    const earlierDirectory = join(directory, 'earlier')
    const relocatedDirectory = join(directory, 'relocated')
    const name = `score.${extension}`
    const earlier = join(earlierDirectory, name)
    const relocated = join(relocatedDirectory, name)
    const independent = join(directory, `independent.${extension}`)
    const first = '<score-partwise><work><work-title>Original</work-title></work></score-partwise>'
    const next = first.replace('Original', 'Edited')
    const backups: string[] = []
    const session = new MusicXmlFileSession(async path => { backups.push(path) })
    try {
      await mkdir(earlierDirectory)
      if (operation === 'opened') {
        await writeFile(earlier, encodeMusicXmlFile(first, earlier))
        expect(await session.open(earlier)).toBe(first)
      } else {
        session.authorizeSave(earlier)
        await session.save(earlier, first)
      }
      const original = await readFile(earlier)
      await rename(earlierDirectory, relocatedDirectory)
      await writeFile(independent, original)

      await expect(session.exportCopy(relocated, next)).rejects.toThrow(/원본 악보/)
      expect(await readFile(relocated)).toEqual(original)
      const beforeRetry = backups.length
      await session.exportCopy(independent, next)
      expect(await session.open(independent)).toBe(next)
      expect(backups).toHaveLength(beforeRetry + 1)
      expect(await readFile(relocated)).toEqual(original)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each(['musicxml', 'mxl'] as const)('protects a recovered %s original in a fresh session', async (extension) => {
    const directory = await mkdtemp(join(tmpdir(), 'studio-xml-recovery-origin-'))
    const previous = join(directory, `previous.${extension}`)
    const moved = join(directory, `moved.${extension}`)
    const independent = join(directory, `copy.${extension}`)
    const original = '<score-partwise><work><work-title>Original</work-title></work></score-partwise>'
    const edited = original.replace('Original', 'Recovered')
    const existing = new MusicXmlFileSession(async () => {})
    const reopened = new MusicXmlFileSession(async () => {})
    try {
      const bytes = Buffer.from(encodeMusicXmlFile(original, previous))
      await writeFile(previous, bytes)
      const { origin } = await existing.openSnapshot(previous)
      await rename(previous, moved)
      await writeFile(independent, bytes)
      // The old path is protected even before it has a file again.
      await expect(reopened.exportCopy(previous, edited, origin)).rejects.toThrow(/원본 악보/)
      if (origin.fileId) {
        await expect(reopened.exportCopy(moved, edited, origin)).rejects.toThrow(/원본 악보/)
        reopened.authorizeSave(moved)
        await expect(reopened.saveSnapshot(moved, edited, undefined, origin)).rejects.toThrow(/원본 악보/)
      }
      expect(await readFile(moved)).toEqual(bytes)
      await reopened.exportCopy(independent, edited, origin)
      expect(await reopened.open(independent)).toBe(edited)
      const accepted = await reopened.openSnapshot(moved)
      await reopened.saveSnapshot(moved, edited, accepted.revision)
      expect(await reopened.open(moved)).toBe(edited)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('preserves the original file when backup fails and permits a later retry', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-save-failure-'))
    const filePath = join(directory, 'score.musicxml')
    let failBackup = false
    const session = new MusicXmlFileSession(async () => {
      if (failBackup) throw new Error('backup unavailable')
    })
    try {
      session.authorizeSave(filePath)
      await session.save(filePath, '<score-partwise version="3.1"/>')
      const original = await readFile(filePath)
      failBackup = true
      await expect(session.save(filePath, '<score-partwise version="4.0"/>')).rejects.toThrow('backup unavailable')
      expect(await readFile(filePath)).toEqual(original)
      failBackup = false
      await session.save(filePath, '<score-partwise version="4.0"/>')
      expect(await session.open(filePath)).toContain('4.0')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it.each(['musicxml', 'mxl'])('supports first save, overwrite, backup, reopen and another save (%s)', async (extension) => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-save-'))
    const filePath = join(directory, `score.${extension}`)
    const backupPath = join(directory, 'backup')
    const first = '<score-partwise><work><work-title>First</work-title></work></score-partwise>'
    const second = first.replace('First', 'Second')
    const backup = async (path: string) => {
      try { await copyFile(path, backupPath) } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
    try {
      const session = new MusicXmlFileSession(backup)
      await expect(session.save(filePath, first)).rejects.toThrow(/대화상자/)
      session.authorizeSave(filePath)
      await session.save(filePath, first)
      const originalBytes = await readFile(filePath)
      await session.save(filePath, second)
      expect(await readFile(backupPath)).toEqual(originalBytes)
      const reopened = new MusicXmlFileSession(backup)
      expect(await reopened.open(filePath)).toBe(second)
      await reopened.save(filePath, first)
      expect(await reopened.open(filePath)).toBe(first)
      await expect(reopened.save(join(directory, 'unselected.xml'), first)).rejects.toThrow(/대화상자/)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
