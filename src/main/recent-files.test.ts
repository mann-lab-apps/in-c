import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { encodeMusicXmlFile } from '../musicxml/container'
import { encodeNativeProject } from '../project/schema'
import { createPartSpanResetFixture } from '../testing/part-span-reset-fixture'
import { fileRevision } from './file-revision'
import { RecentFileStore } from './recent-files'

describe('shared native/MusicXML recent index', () => {
  it('reads legacy XML entries and retains native format after restart/removal', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recent-'))
    const path = join(directory, 'recent.json')
    try {
      const legacy = { filePath: '/old.xml', fileName: 'old.xml', openedAt: '2026-09-12' }
      await writeFile(path, JSON.stringify([legacy]))
      const store = new RecentFileStore(() => path)
      await store.add({ filePath: '/new.chromatics', fileName: 'new.chromatics', format: 'native' })
      const reopened = new RecentFileStore(() => path)
      expect(await reopened.list()).toEqual([expect.objectContaining({ format: 'native' }), legacy])
      expect(await reopened.remove('/new.chromatics')).toEqual([legacy])
      expect(await readdir(directory)).toEqual(['recent.json'])
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it('serializes concurrent additions with deduplication and a five-entry limit', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recent-order-'))
    const path = join(directory, 'recent.json')
    try {
      const store = new RecentFileStore(() => path)
      const jobs = Array.from({ length: 7 }, (_, index) => store.add({ filePath: `/${index}.xml`, fileName: `${index}.xml` }))
      for (const job of jobs) await job
      expect((await store.list()).map(row => row.fileName)).toEqual(['6.xml', '5.xml', '4.xml', '3.xml', '2.xml'])
      await store.add({ filePath: '/4.xml', fileName: '4.xml' })
      expect((await store.list()).map(row => row.fileName)).toEqual(['4.xml', '6.xml', '5.xml', '3.xml', '2.xml'])
      await writeFile(path, '{bad')
      await expect(store.add({ filePath: '/new', fileName: 'new' })).rejects.toThrow()
      expect(await readFile(path, 'utf8')).toBe('{bad')
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it.each(['missing', 'directory'] as const)('preserves the recent index when a saved target is %s', async kind => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recent-target-'))
    const index = join(directory, 'recent.json')
    const savedFile = join(directory, 'saved.mxl')
    const existing = [{ filePath: '/legacy.xml', fileName: 'legacy.xml', openedAt: '2026-09-12' }]
    const original = JSON.stringify(existing)
    try {
      await writeFile(index, original)
      if (kind === 'directory') await mkdir(savedFile)
      const store = new RecentFileStore(() => index)
      const input = { filePath: savedFile, fileName: 'saved.mxl', requireExistingFile: true }
      await expect(store.add(input)).rejects.toThrow('최근 악보에 등록할 파일 경로')
      expect(await readFile(index, 'utf8')).toBe(original)
      if (kind === 'directory') await rmdir(savedFile)
      await writeFile(savedFile, 'restored score fixture')
      expect(await store.add(input)).toEqual([expect.objectContaining({ filePath: savedFile }), ...existing])
      expect(await readFile(savedFile, 'utf8')).toBe('restored score fixture')
    } finally { await rm(directory, { recursive: true, force: true }) }
  })

  it.each(['native', 'mxl'] as const)('checks the saved %s revision and accepts equivalent packaging', async format => {
    const directory = await mkdtemp(join(tmpdir(), 'chromatics-recent-revision-'))
    const index = join(directory, 'recent.json')
    const fileName = format === 'native' ? 'saved.chromatics' : 'saved.mxl'
    const filePath = join(directory, fileName)
    const project = createPartSpanResetFixture()
    const contents = format === 'native' ? encodeNativeProject(project) : '<score-partwise version="4.0"/>'
    const changed = format === 'native'
      ? encodeNativeProject({ ...project, score: { ...project.score, title: 'A different score' } })
      : encodeMusicXmlFile('<score-partwise version="4.0"><movement-title>Another score</movement-title></score-partwise>', fileName)
    const repackaged = format === 'native'
      ? JSON.stringify(JSON.parse(contents), null, 2)
      : zipSync(unzipSync(encodeMusicXmlFile(contents, fileName)), { level: 0 })
    const input = { filePath, fileName, ...(format === 'native' ? { format } : {}), expectedRevision: fileRevision(contents) }
    const prior = '[{"filePath":"/recent.xml","fileName":"recent.xml","openedAt":"2026-12-16"}]'
    try {
      await writeFile(index, prior)
      await writeFile(filePath, changed)
      const store = new RecentFileStore(() => index)
      await expect(store.add(input)).rejects.toThrow('저장 당시의 내용과 다릅니다')
      expect(await readFile(index, 'utf8')).toBe(prior)
      expect(await readFile(filePath)).toEqual(Buffer.from(changed))
      await writeFile(filePath, repackaged)
      expect((await store.add(input))[0]).toEqual({ filePath, fileName,
        ...(format === 'native' ? { format } : {}), openedAt: expect.any(String) })
    } finally { await rm(directory, { recursive: true, force: true }) }
  })
})
