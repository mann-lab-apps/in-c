import { expect, it } from 'vitest'
import { createScore, TICKS_PER_QUARTER } from '../score-core'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { parseMusicXmlWithReport, serializeMusicXml } from './index'

it.each([
  { global: undefined, tick: 0 },
  { global: undefined, tick: TICKS_PER_QUARTER },
  { global: 96, tick: 0 }
])('round trips a positioned opening tempo at $tick with global $global', ({ global, tick }) => {
  const score = createScore({
    tempo: global ? { bpm: global, beatUnit: 'quarter' } : undefined,
    tempoEvents: [{ id: 'local', measureId: 'measure-1', tick, bpm: 127, beatUnit: 'quarter' }]
  })
  const before = structuredClone(score)
  const xml = serializeMusicXml(score)
  const { score: reopened, report } = parseMusicXmlWithReport(xml)
  expect(reopened.tempo?.bpm).toBe(global)
  expect(reopened.tempoEvents).toMatchObject([{ bpm: 127, tick }])
  expect(report.warnings).toEqual([])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
  expect(score).toEqual(before)
})

it('distinguishes a positioned opening tempo from a global first direction without changing the mark order', () => {
  const score = createScore({
    tempoEvents: [127, 136].map(bpm => ({
      id: 'local-' + bpm, measureId: 'measure-1', tick: 0, bpm, beatUnit: 'quarter'
    }))
  })
  score.parts[0]!.id = 'ddirori-studio-tempo-event-1'
  const xml = serializeMusicXml(score)
  expect(xml.match(/<direction [^>]*id="ddirori-studio-tempo-event-2"/g)).toHaveLength(1)
  const opened = parseMusicXmlWithReport(xml).score
  expect(opened.tempo).toBeUndefined()
  expect(opened.tempoEvents?.map(event => event.bpm)).toEqual([127, 136])
  expect(serializeMidi(opened)).toEqual(serializeMidi(score))
  const ordinary = parseMusicXmlWithReport(xml.replace('ddirori-studio-tempo-event-2', 'unrelated-id')).score
  expect(ordinary.tempo?.bpm).toBe(127)
  expect(ordinary.tempoEvents?.map(event => event.bpm)).toEqual([136])
})
