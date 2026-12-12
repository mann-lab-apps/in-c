import { expect, it } from 'vitest'
import { createDamperPassFixture } from '../testing/damper-pass-fixture'
import { createPlaybackTimeline } from '../renderer/src/playback/timeline'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { parseMusicXml, parseMusicXmlWithReport, serializeMusicXml } from './index'

it.each([
  ['direct', 'sound[2]', 'yes', 127],
  ['direction', 'direction[2].sound', '70', 89],
  ['release', 'sound[3]', 'no', 127]
] as const)('reports a %s damper condition and preserves existing playback', (kind, path, value, press) => {
  const { xml, plain } = createDamperPassFixture(kind)
  const { score, report } = parseMusicXmlWithReport(xml)
  const control = parseMusicXmlWithReport(plain)
  const pedal = createPlaybackTimeline(score).pedalEvents?.map(event => [event.startBeat, event.value])

  expect(score).toEqual(control.score)
  expect(control.report.warnings).toEqual([])
  expect(pedal).toEqual([[1, press], [3, 0], [4, 0], [5, press], [7, 0]])
  expect(serializeMidi(parseMusicXml(serializeMusicXml(score)))).toEqual(serializeMidi(control.score))
  expect(report.warnings).toEqual([
    expect.objectContaining({
      code: 'unsupported-direction',
      partNumber: 1,
      measureNumber: 1,
      repeatCondition: 'damper-pedal',
      path: `part[1].measure[1].${path}.@time-only`,
      message: expect.stringContaining(`time-only="2" (damper-pedal="${value}")`)
    })
  ])
})

it('reports both affected instructions when tempo and damper share one condition', () => {
  const { xml } = createDamperPassFixture('mixed')
  const { report } = parseMusicXmlWithReport(xml)
  expect(report.warnings.map(warning => warning.repeatCondition)).toEqual(['tempo', 'damper-pedal'])
  expect(report.warnings.map(warning => warning.path)).toEqual([
    'part[1].measure[1].sound[1].@time-only',
    'part[1].measure[1].sound[1].@time-only'
  ])
})
