import { expect, it } from 'vitest'
import { parseMusicXml, serializeMusicXml } from '../../../musicxml'
import { TICKS_PER_QUARTER } from '../../../score-core'
import { createRepeatTempoStateFixture } from '../../../testing/repeat-tempo-state-fixture'
import { serializeMidi } from '../midi/serialize-midi'
import { beatDeltaToSeconds, createPlaybackTimeline, resolveQuarterBpmAtBeat } from './timeline'

const closing = { id: 'closing', measureId: 'implicit-repeat', tick: 2 * TICKS_PER_QUARTER, bpm: 142 }
const opening = { id: 'opening', measureId: 'implicit-tail', tick: 0, bpm: 145 }

it.each([
  { edit: 'closing', points: [opening, closing], rate: 145 },
  { edit: 'opening', points: [closing, opening], rate: 145 },
  { edit: 'closing only', points: [closing], rate: 142 },
  { edit: 'two at the opening', points: [opening, { ...opening, id: 'last', bpm: 151 }, closing], rate: 151 }
])('plays the new measure at its own tempo after editing $edit', ({ points, rate }) => {
  const score = createRepeatTempoStateFixture()
  score.parts[0].staves[0].measures[0].repeat = undefined
  score.tempoEvents = points.map(point => ({ ...point, beatUnit: 'quarter' }))
  const before = structuredClone(score)
  const timeline = createPlaybackTimeline(score)
  expect(resolveQuarterBpmAtBeat(timeline, 2, 120)).toBe(rate)
  expect(beatDeltaToSeconds(timeline, 2, 4, 120)).toBeCloseTo(120 / rate, 10)
  expect(serializeMidi(score)).toEqual(serializeMidi(parseMusicXml(serializeMusicXml(score))))
  expect(score).toEqual(before)
})
