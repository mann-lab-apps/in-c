import { inflateSync } from 'fflate'
import packed from 'virtual:studio-manual'
import manifest from '../../../docs/product/studio-manual/manifest.json'
import { studioShortcutMarkdown } from './studio-shortcuts'

// Keep the handbook compressed until the first read or search.
let start: { bytes: Uint8Array; text: string } | undefined
let documents: Record<string, string> | undefined

function unpack({ data, size }: typeof packed.start, dictionary?: Uint8Array) {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return inflateSync(bytes, { dictionary, out: new Uint8Array(size) })
}

function readStart() {
  const bytes = unpack(packed.start)
  return { bytes, text: new TextDecoder('utf-16le').decode(bytes) }
}

function readDocuments(dictionary: Uint8Array): Record<string, string> {
  const bytes = unpack(packed.chapters, dictionary)
  return JSON.parse(new TextDecoder('utf-16le').decode(bytes))
}

export const manualVersion = manifest.productVersion
export const shortcutMarkdown = studioShortcutMarkdown()
export const manualChapters = manifest.chapters.map(chapter => ({
  ...chapter,
  get content(): string {
    if (chapter.id === 'shortcuts') return shortcutMarkdown
    start ??= readStart()
    if (chapter.id === 'start') return start.text
    documents ??= readDocuments(start.bytes)
    return documents[chapter.file]
  }
}))

export type ManualSection = { chapterId: string; file: string; chapterTitle: string; title: string; anchor: string; content: string }

function chapterSections(chapter: typeof manualChapters[number]): ManualSection[] {
  return chapter.content.split(/(?=^<a id="[a-z0-9-]+"><\/a>\s*\n## )/m).map(part => ({
    chapterId: chapter.id,
    file: chapter.file,
    chapterTitle: chapter.title,
    title: part.match(/^##? (.+)$/m)?.[1] ?? chapter.title,
    anchor: part.match(/^<a id="([a-z0-9-]+)"><\/a>/m)?.[1] ?? '',
    content: part
  }))
}

export function manualSections(): ManualSection[] {
  return manualChapters.flatMap(chapterSections)
}

function normalize(text: string) {
  return text.normalize('NFC').toLocaleLowerCase()
}

// The bundled manual is immutable. Build its index once on the first nonempty search.
function buildSearchIndex() {
  return manualChapters
    .filter(chapter => chapter.id !== 'checklist' && chapter.id !== 'index')
    .flatMap(chapterSections)
    .map(section => ({
      section,
      text: normalize(`${section.chapterTitle} ${section.title} ${section.content}`)
    }))
}

let searchIndex: ReturnType<typeof buildSearchIndex> | undefined

export function searchManual(query: string): ManualSection[] {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  searchIndex ??= buildSearchIndex()
  return searchIndex
    .filter(({ text }) => words.every(word => text.includes(word)))
    .map(({ section }) => ({ ...section }))
}

export function resolveManualLink(href: string, current: string): { chapterId: string; anchor: string } | undefined {
  const [file, anchor = ''] = href.split('#')
  const chapter = file ? manualChapters.find(item => item.file === file) : manualChapters.find(item => item.id === current)
  return chapter ? { chapterId: chapter.id, anchor } : undefined
}
