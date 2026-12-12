import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { createLyricExtensionFixture } from '../testing/lyric-extension-fixture'
import { parseMusicXmlWithReport, serializeMusicXml } from './index'

it('reports both explicit endpoints with their source locations and keeps the ordinary imported syllable', () => {
  const source = parseMusicXmlWithReport(createLyricExtensionFixture('segmented'))
  const control = parseMusicXmlWithReport(createLyricExtensionFixture('ordinary'))
  expect(source.report.warnings.filter(warning => 'lyricExtensionLoss' in warning)).toEqual([
    expect.objectContaining({
      code: 'unsupported-notation', lyricExtensionLoss: true, partNumber: 2, measureNumber: 7, eventIndex: 1,
      path: 'part[2].measure[7].note[1].lyric[2].extend.@type',
      message: expect.stringContaining('"type":"start"')
    }),
    expect.objectContaining({
      code: 'unsupported-notation', lyricExtensionLoss: true, partNumber: 2, measureNumber: 7, eventIndex: 2,
      path: 'part[2].measure[7].note[2].lyric[1].extend.@type',
      message: expect.stringContaining('"type":"stop"')
    })
  ])
  expect(control.report.warnings).toEqual([])
  expect(source.score).toEqual(control.score)
  expect(source.score.parts[1].staves[0].measures[0].voices[0].events[0]).toMatchObject({
    lyrics: [{ number: 1, text: '푸른 새벽' }, { number: 2, text: '다시 노래', extend: true }]
  })
  expect(serializeMidi(source.score)).toEqual(serializeMidi(control.score))
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(source.score))).score).toEqual(control.score)
  const currentCopy = serializeMusicXml(source.score)
  expect(currentCopy).toContain('<extend/>')
  expect(parseMusicXmlWithReport(currentCopy).report.warnings).toEqual([])
})

it('diagnoses even an untyped continuation that has no lyric text', () => {
  const { report } = parseMusicXmlWithReport(createLyricExtensionFixture('untyped-tail'))
  expect(report.warnings).toEqual([expect.objectContaining({
    lyricExtensionLoss: true,
    path: 'part[2].measure[7].note[2].lyric[1].extend',
    message: expect.stringContaining('"textless":true')
  })])
})
