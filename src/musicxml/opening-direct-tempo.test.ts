import { expect, it } from 'vitest'
import { TICKS_PER_QUARTER } from '../score-core'
import { createDirectSoundTempoFixture } from '../testing/direct-sound-tempo-fixture'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { parseMusicXmlWithReport, serializeMusicXml } from './index'

const local = '<direction id="ddirori-studio-tempo-event-1">'
const direct = createDirectSoundTempoFixture('direct').xml
const initial = { tick: 0, bpm: 120 }
const next = { tick: TICKS_PER_QUARTER, bpm: 60, transparent: true }

it.each([
  { kind: 'later hidden sound', xml: direct, expected: [initial, next] },
  { kind: 'redundant sound', xml: createDirectSoundTempoFixture('matching').xml, expected: [initial] },
  { kind: 'different sound on the same beat', xml: direct.replace('<offset>1</offset>', ''), expected: [initial, { ...next, tick: 0 }] }
])('keeps an explicit opening tempo local with a $kind', ({ xml, expected }) => {
  const { score, report } = parseMusicXmlWithReport(xml.replace('<direction>', local))
  expect(score.tempo).toBeUndefined()
  expect(score.tempoEvents).toMatchObject(expected)
  expect(score.tempoEvents?.[0].transparent).toBeFalsy()
  expect(report.warnings).toEqual([])

  const reopened = parseMusicXmlWithReport(serializeMusicXml(score)).score
  expect(reopened.tempo).toBeUndefined()
  expect(reopened.tempoEvents).toMatchObject(expected)
  expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
})

it('keeps the ordinary global tempo for an unrelated direction ID with a later sound', () => {
  const { score } = parseMusicXmlWithReport(direct.replace('<direction>', '<direction id="other">'))
  expect(score.tempo?.bpm).toBe(120)
  expect(score.tempoEvents).toMatchObject([next])
})

it('keeps the opening point when the only direct sound occurs in the next measure', () => {
  const xml = createDirectSoundTempoFixture('direction').xml
    .replace('<direction>', local)
    .replaceAll('60', '127')
    .replace('</part>', '<measure number="2"><sound tempo="145"/><note><rest/><duration>4</duration><type>whole</type></note></measure></part>')
  const { score } = parseMusicXmlWithReport(xml)
  const reopened = parseMusicXmlWithReport(serializeMusicXml(score)).score
  for (const version of [score, reopened]) {
    expect(version.tempo).toBeUndefined()
    expect(version.tempoEvents).toMatchObject([
      { measureId: 'measure-1', tick: 0, bpm: 127 },
      { measureId: 'measure-2', tick: 0, bpm: 145, transparent: true }
    ])
  }
  expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
})
