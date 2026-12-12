import { createLyricPassFixture } from './lyric-pass-fixture'

export function createLyricExtensionFixture(kind: 'ordinary' | 'segmented' | 'untyped-tail'): string {
  const score = createLyricPassFixture().replace('가사 반복 회차 조건', '가사 멜리스마 이어짐')
  const tail = kind === 'segmented' ? '<extend type="stop"/>' : '<extend/>'
  const head = kind === 'segmented' ? '<extend type="start"/>' : '<extend/>'
  const withHead = score.replace('<text>다시 노래</text></lyric>', `<text>다시 노래</text>${head}</lyric>`)
  if (kind === 'ordinary') return withHead
  const firstNoteEnd = withHead.indexOf('</note>', withHead.indexOf('<part id="P2">'))
  const nextNoteEnd = withHead.indexOf('</note>', firstNoteEnd + '</note>'.length)
  return `${withHead.slice(0, nextNoteEnd)}<lyric number="2">${tail}</lyric>${withHead.slice(nextNoteEnd)}`
}
