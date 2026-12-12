import { createNotePassFixture } from './note-pass-fixture'

export function createLyricPassFixture(condition?: string, continuation = false): string {
  const { xml } = createNotePassFixture('control')
  const attribute = condition === undefined ? '' : ` time-only="${condition}"`
  const firstVerse = '<lyric number="1"><syllabic>single</syllabic><text>푸른 새벽</text></lyric>'
  const secondVerse = `<lyric number="2"${attribute}>${
    continuation ? '<extend type="continue"/>' : '<syllabic>single</syllabic><text>다시 노래</text>'
  }</lyric>`
  const part = xml.indexOf('<part id="P2">')
  const firstNoteEnd = xml.indexOf('</note>', part)
  return `${xml.slice(0, firstNoteEnd)}${firstVerse}${secondVerse}${xml.slice(firstNoteEnd)}`
    .replace('음표 반복 회차 조건', '가사 반복 회차 조건')
}
