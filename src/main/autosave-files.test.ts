import { TICKS_PER_QUARTER } from '../score-core'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createNewScore } from '../renderer/src/editor/new-score'
import { createNativeProject } from '../project/schema'
import { AutosaveFileStore } from './autosave-files'

describe('atomic native/legacy autosave store', () => {
  it('retains native envelope and reopens it after process-local state is gone', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recovery-'))
    const path = join(directory, 'autosave.json')
    try {
      const project = createNativeProject(createNewScore({ title: 'Recovery', templateId: 'string-quartet', keySignature: { fifths: 0 }, timeSignature: { beats: 4, beatType: 4 }, measureCount: 4 }))
      project.view = { mode: 'part', partId: 'cello' }
      project.partLayouts = [{ partId: 'cello', title: 'Cello part', layout: { pageSetup: { staffSizePercent: 90 } } }]
      const store = new AutosaveFileStore(() => path)
      await store.write({ score: project.score, project, metadata: { title: 'Recovery', updatedAt: '2026-09-13', version: 'test' } })
      const reopened = new AutosaveFileStore(() => path)
      const fresh = await reopened.read()
      expect(fresh?.project).toEqual(JSON.parse(JSON.stringify(project)))
      expect(fresh?.score).toEqual(fresh?.project?.score)
      expect(await readdir(directory)).toEqual(['autosave.json'])
      const good = await readFile(path)
      expect(() => store.write({ ...fresh!, project: { ...project, version: 999 } as never })).toThrow()
      expect(await readFile(path)).toEqual(good)
      const tracked = await reopened.read(true)
      expect(tracked?.recoveryId).toEqual(expect.any(String))
      expect((await readFile(path))).toEqual(good)
      expect(tracked?.recoveryDocumentId).toEqual(tracked?.recoveryId)
      await reopened.clear({ recoveryDocumentId: tracked!.recoveryDocumentId! })
      expect(await reopened.read()).toBeNull()
      await writeFile(path, '{broken')
      await expect(store.read()).rejects.toThrow()
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it('keeps a large imported score recoverable when its optional project is too large', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recovery-large-import-'))
    const path = join(directory, 'recovery.json')
    try {
      const score = createNewScore({ title: 'Imported score', templateId: 'string-quartet',
        keySignature: { fifths: 0 }, timeSignature: { beats: 4, beatType: 4 }, measureCount: 4 })
      const measureId = score.parts[0].staves[0].measures[0].id
      const text = 'a'.repeat(8000)
      score.staffTexts = Array.from({ length: 2150 }, (_, index) => ({ id: `text-${index}`, measureId, text }))
      const project = createNativeProject(score)
      project.view = { mode: 'part', partId: score.parts[1].id }
      const musicXmlOrigin = { path: join(directory, 'import.mxl'), fileId: '4:12:1732300624000000000' }
      const snapshot = { score, project, musicXmlOrigin, metadata: { title: score.title, updatedAt: '2026-12-05', version: 'test' } }
      const store = new AutosaveFileStore(() => path)

      expect(() => store.write(snapshot)).toThrow('16 MiB limit')
      await store.write(snapshot, true)
      const recovered = await new AutosaveFileStore(() => path).read()
      expect(recovered?.project).toBeUndefined()
      expect(recovered?.score).toEqual(JSON.parse(JSON.stringify(score)))
      expect(recovered?.musicXmlOrigin).toEqual(musicXmlOrigin)

      const blocked = join(directory, 'not-a-directory')
      await writeFile(blocked, 'keep me')
      const denied = new AutosaveFileStore(() => join(blocked, 'recovery.json'))
      await expect(denied.write(snapshot, true)).rejects.toMatchObject({ code: 'EEXIST' })
      expect(await readFile(blocked, 'utf8')).toBe('keep me')
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it('orders write/clear/read operations and still accepts legacy score-only recovery', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recovery-order-'))
    const path = join(directory, 'autosave.json')
    try {
      const store = new AutosaveFileStore(() => path)
      const snapshot = { score: { title: 'Legacy' }, metadata: { title: 'Legacy', updatedAt: '2026-09-13', version: 'test' } }
      const writing = store.write(snapshot)
      const clearing = store.clear()
      const reading = store.read()
      await writing
      await clearing
      expect(await reading).toBeNull()
      await store.write(snapshot)
      expect(await store.read()).toEqual(snapshot)
      // Incomplete protection data must not make an otherwise valid recovery unreadable.
      await writeFile(path, JSON.stringify({ ...snapshot, musicXmlOrigin: { path: 42 } }))
      const recovered = await store.read()
      expect(recovered?.score).toEqual(snapshot.score)
      expect(recovered?.musicXmlOrigin).toBeUndefined()
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it('clears only the requested committed recovery, even if a newer write has the same contents', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recovery-owner-'))
    const path = join(directory, 'recovery.json')
    try {
      const store = new AutosaveFileStore(() => path)
      const snapshot = { score: { title: 'Same score' }, metadata: { title: 'Same score', updatedAt: '2026-12-19', version: 'test' } }
      await store.write(snapshot, false, { recoveryId: 'saved-a', recoveryDocumentId: 'document-a' })
      const committed = await readFile(path)
      const changedFile = async () => { throw new Error('The saved file changed') }
      await expect(store.clear({ recoveryDocumentId: 'document-b' }, changedFile)).rejects.toThrow('The saved file changed')
      expect(await readFile(path)).toEqual(committed)
      await store.clear({ recoveryDocumentId: 'document-b' }, async () => true)
      expect(await readFile(path)).toEqual(committed)
      await expect(store.clear({ recoveryId: 'not-saved-yet' }, changedFile)).resolves.toBeUndefined()

      const newer = store.write(snapshot, false, { recoveryId: 'unsaved-b', recoveryDocumentId: 'document-b' })
      await store.clear({ recoveryId: 'saved-a' })
      await store.clear({ recoveryDocumentId: 'document-a' })
      await newer
      expect(await readFile(path)).toEqual(committed)
      expect(await store.read()).toEqual(snapshot)
      await store.clear({ recoveryId: 'unsaved-b' }, async () => false)
      expect(await store.read()).toEqual(snapshot)
      await expect(store.clear({ recoveryDocumentId: 'document-b' }, changedFile)).rejects.toThrow('The saved file changed')
      expect(await store.read()).toEqual(snapshot)
      await store.clear({ recoveryDocumentId: 'document-b' })
      expect(await store.read()).toBeNull()
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it('keeps the original information next to the exact legacy-compatible recovery', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recovery-origin-'))
    const path = join(directory, 'recovery.json')
    const receiptFor = (contents: string) =>
      `.autosave-origin-${createHash('sha256').update(contents).digest('hex')}.json`
    const snapshot = { score: { title: 'Imported' }, metadata: { title: 'Imported', updatedAt: '2026-12-06', version: 'test' } }
    const musicXmlOrigin = { path: join(directory, 'original.mxl'), fileId: '4:22:1732300624000000000' }
    const store = new AutosaveFileStore(() => path)
    try {
      await store.write({ ...snapshot, musicXmlOrigin })
      const contents = await readFile(path, 'utf8')
      expect(JSON.parse(contents)).toEqual(snapshot)
      expect(await store.read()).toEqual({ ...snapshot, musicXmlOrigin })
      const origin = receiptFor(contents)
      const uncommittedOrigin = receiptFor(JSON.stringify({ ...snapshot, score: { title: 'Uncommitted edit' } }))
      await writeFile(join(directory, uncommittedOrigin), JSON.stringify({ ...musicXmlOrigin, path: '/different-score.mxl' }))
      expect(await new AutosaveFileStore(() => path).read()).toEqual({ ...snapshot, musicXmlOrigin })

      // An earlier build can replace the score without knowing the optional record exists.
      const earlierWrite = { ...snapshot, score: { title: 'Edit made in earlier app' } }
      await writeFile(path, JSON.stringify(earlierWrite))
      expect(await store.read()).toEqual(earlierWrite)
      await store.write({ ...snapshot, musicXmlOrigin })
      expect((await readdir(directory)).sort()).toEqual([origin, 'recovery.json'])
      await writeFile(join(directory, origin), '{broken')
      expect(await store.read()).toEqual(snapshot)
      await store.clear()
      expect(await readdir(directory)).toEqual([])
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it.each(['write', 'clear'] as const)('removes an interrupted writer only after a successful %s', async operation => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-interrupted-autosave-'))
    const path = join(directory, 'recovery.json')
    const id = '01234567-1234-4321-8123-0123456789ab'
    const stoppedPid = 2147483600
    const activePid = 2147483601
    const inaccessiblePid = 2147483602
    const nameFor = (pid: number) => `.autosave-${pid}-${id}.tmp`
    const stopped = nameFor(stoppedPid)
    const keep = [nameFor(activePid), nameFor(inaccessiblePid), nameFor(process.pid), `.autosave-${id}.tmp`]
    const signal = vi.spyOn(process, 'kill').mockImplementation(pid => {
      if (pid === stoppedPid) throw Object.assign(new Error('process exited'), { code: 'ESRCH' })
      if (pid === inaccessiblePid) throw Object.assign(new Error('permission denied'), { code: 'EPERM' })
      return true
    })
    try {
      const snapshot = { score: { title: 'Committed' }, metadata: { title: 'Committed', updatedAt: '2026-12-04', version: 'test' } }
      await new AutosaveFileStore(() => path).write(snapshot)
      await Promise.all([...keep, stopped].map(name => writeFile(join(directory, name), 'an interrupted write')))
      const store = new AutosaveFileStore(() => path)
      expect(await store.read()).toEqual(snapshot)
      expect(await readFile(join(directory, stopped), 'utf8')).toBe('an interrupted write')
      if (operation === 'clear') {
        await store.clear()
        expect(await store.read()).toBeNull()
      } else {
        const newer = { ...snapshot, score: { title: 'New edit' } }
        await store.write(newer)
        expect(await store.read()).toEqual(newer)
      }
      expect((await readdir(directory)).sort()).toEqual((operation === 'clear' ? keep : [...keep, 'recovery.json']).sort())
      expect(signal).toHaveBeenCalledWith(stoppedPid, 0)
      expect(signal).not.toHaveBeenCalledWith(process.pid, 0)
    } finally {
      signal.mockRestore()
      await rm(directory, { recursive: true, force: true })
    }
  })
})

it('reopens legacy and fine score-only recovery ticks in the same editor units', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'chromatics-recovery-ticks-'))
  const path = join(directory, 'autosave.json')
  const open = () => new AutosaveFileStore(() => path)
  const score = createNewScore({
    title: 'Recovery', templateId: 'string-quartet', keySignature: { fifths: 0 },
    timeSignature: { beats: 4, beatType: 4 }, measureCount: 4
  })
  const measureId = score.parts[0].staves[0].measures[0].id
  const snapshot = { score, metadata: { title: score.title, updatedAt: '2026-12-01', version: 'test' } }
  try {
    score.expressionTexts = [{ id: 'during', measureId, tick: 13440, text: 'poco' }]
    await writeFile(path, JSON.stringify(snapshot))
    const restored = (await open().read())!.score
    expect(restored).toMatchObject({ expressionTexts: [{ tick: TICKS_PER_QUARTER }] })
    await open().write({ ...snapshot, score: restored })
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(snapshot)
    score.expressionTexts[0].tick = 4 * TICKS_PER_QUARTER / 9
    await open().write(snapshot)
    const wire = JSON.parse(await readFile(path, 'utf8'))
    expect(wire).toMatchObject({ tickRate: TICKS_PER_QUARTER, score: JSON.parse(JSON.stringify(score)) })
    expect(await open().read()).toEqual(snapshot)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
