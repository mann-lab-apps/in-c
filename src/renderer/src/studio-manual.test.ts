import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import manifest from '../../../docs/product/studio-manual/manifest.json'
import { manualChapters, manualSections, searchManual, shortcutMarkdown } from './studio-manual'

it('restores every offline chapter including the generated shortcut reference', () => {
  expect(manualChapters.map(chapter => chapter.file)).toEqual(manifest.chapters.map(chapter => chapter.file))
  for (const { file, content } of manualChapters) {
    const source = readFileSync(new URL(`../../../docs/product/studio-manual/${file}`, import.meta.url), 'utf8')
    expect(content).toBe(source.replace(/\r\n/g, '\n'))
  }
})

it('searches generated shortcuts, normalizes Korean input and excludes reference lists', () => {
  const sections = manualSections()
  expect(sections.filter(section => section.chapterId === 'shortcuts').map(item => item.content).join(''))
    .toBe(shortcutMarkdown)
  expect(searchManual('  ')).toEqual([])
  for (const query of ['파일 저장', '재생', '선택 명령 단축키 해제', 'mUsIcXmL']) {
    const words = query.toLocaleLowerCase().split(' ')
    const expected = sections.filter(item => {
      if (item.chapterId === 'checklist' || item.chapterId === 'index') return false
      const text = `${item.chapterTitle} ${item.title} ${item.content}`.normalize('NFC').toLocaleLowerCase()
      return words.every(word => text.includes(word))
    })
    expect(expected.length).toBeGreaterThan(0)
    expect(searchManual(query.normalize('NFD'))).toEqual(expected)
  }
})

it('keeps each search result independent of earlier callers', () => {
  const results = searchManual('파일')
  expect(results.length).toBeGreaterThan(0)
  const original = { ...results[0] }
  results[0].title = 'changed'
  results.pop()
  expect(searchManual('파일')[0]).toEqual(original)
})

it('unpacks only the opening chapter until navigation or search needs the others', async () => {
  const expected = searchManual('파일 저장')
  vi.resetModules()
  const decode = vi.spyOn(globalThis, 'atob')
  try {
    const manual = await import('./studio-manual')
    const read = (id: string) => manual.manualChapters.find(chapter => chapter.id === id)!.content
    expect(read('shortcuts')).toBe(shortcutMarkdown)
    expect(manual.searchManual('   ')).toEqual([])
    expect(decode).not.toHaveBeenCalled()
    const first = read('start')
    expect(read('start')).toBe(first)
    expect(decode).toHaveBeenCalledTimes(1)
    expect(manual.searchManual('파일 저장')).toEqual(expected)
    expect(read('workspace')).toContain('#')
    expect(decode).toHaveBeenCalledTimes(2)
  } finally {
    decode.mockRestore()
  }
})
