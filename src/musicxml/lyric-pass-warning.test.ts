import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { createLyricPassFixture } from '../testing/lyric-pass-fixture'
import { expandScoreRepeatsForMusicXml } from './expand-repeats'
import { parseMusicXmlWithReport, serializeMusicXml } from './index'

it('reports the source lyric and pass list while retaining ordinary verses and repeat playback', () => {
  const { score, report } = parseMusicXmlWithReport(createLyricPassFixture('1, 3'))
  const control = parseMusicXmlWithReport(createLyricPassFixture())
  expect(report.warnings).toEqual([...control.report.warnings, expect.objectContaining({
    code: 'unsupported-notation',
    partNumber: 2,
    measureNumber: 7,
    eventIndex: 1,
    repeatCondition: 'lyric',
    path: 'part[2].measure[7].note[1].lyric[2].@time-only',
    message: expect.stringContaining('"timeOnly":"1, 3"')
  })])
  expect(score).toEqual(control.score)
  expect(score.parts[1].staves[0].measures[0].voices[0].events[0]).toMatchObject({
    type: 'note', lyrics: [{ number: 1, text: '푸른 새벽' }, { number: 2, text: '다시 노래' }]
  })
  expect(serializeMidi(score)).toEqual(serializeMidi(control.score))
  const native = decodeNativeProject(encodeNativeProject(createNativeProject(score)))
  expect(native.score).toEqual(control.score)
  const copy = serializeMusicXml(score)
  expect(copy).not.toContain('time-only')
  expect(parseMusicXmlWithReport(copy).score).toEqual(control.score)
  const measures = expandScoreRepeatsForMusicXml(score).parts[1].staves[0].measures
  expect(measures).toHaveLength(2)
  for (const measure of measures) {
    expect(measure.voices[0].events[0]).toMatchObject({
      lyrics: [{ number: 1, text: '푸른 새벽' }, { number: 2, text: '다시 노래' }]
    })
  }
})

it('diagnoses a pass-restricted lyric continuation with no text element', () => {
  const source = parseMusicXmlWithReport(createLyricPassFixture('2', true))
  const control = parseMusicXmlWithReport(createLyricPassFixture(undefined, true))
  expect(source.report.warnings).toEqual([...control.report.warnings, expect.objectContaining({
    repeatCondition: 'lyric',
    path: 'part[2].measure[7].note[1].lyric[2].@time-only',
    message: expect.stringContaining('"timeOnly":"2"')
  })])
  expect(source.score).toEqual(control.score)
})
