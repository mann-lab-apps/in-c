import { expect, it } from 'vitest'
import { measureDurationTicks, TICKS_PER_QUARTER } from '../score-core'
import { createCreditImageFixture } from '../testing/credit-image-fixture'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { parseMusicXml } from './parse'
import { serializeMusicXml } from './serialize'

it.each([0, TICKS_PER_QUARTER])('round trips a global tempo authored on the second part at tick %i', tick => {
  const score = parseMusicXml(createCreditImageFixture('control'))
  score.tempo = { bpm: 120, beatUnit: 'quarter' }
  score.tempoEvents = [{
    id: 'secondary-tempo',
    measureId: score.parts[1].staves[0].measures[0].id,
    tick,
    bpm: 96,
    beatUnit: 'quarter'
  }]
  const original = structuredClone(score)
  const exported = serializeMusicXml(score)
  const reopened = parseMusicXml(exported)
  expect(reopened.tempo?.bpm).toBe(120)
  expect(reopened.tempoEvents).toMatchObject([{ measureId: 'measure-1', tick, bpm: 96 }])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
  expect(score).toEqual(original)
})

it('keeps a secondary tempo out of the primary staff when an earlier pickup changes its start', () => {
  const source = createCreditImageFixture('control')
  const offset = source.indexOf('<part id="P2">')
  const changed = source.slice(0, offset) + source.slice(offset)
    .replace('<measure number="1">', '<measure number="1" implicit="yes">')
    .replace('<duration>16</duration><type>whole</type>', '<duration>8</duration><type>half</type>')
  const score = parseMusicXml(changed)
  expect(measureDurationTicks(score.parts[1].staves[0].measures[0])).toBe(2 * TICKS_PER_QUARTER)
  score.tempo = { bpm: 120, beatUnit: 'quarter' }
  score.tempoEvents = [{
    id: 'independent-start',
    measureId: score.parts[1].staves[0].measures[1].id,
    tick: 0,
    bpm: 96,
    beatUnit: 'quarter'
  }]
  const xml = serializeMusicXml(score)
  const primary = xml.slice(xml.indexOf('<part id="P1">'), xml.indexOf('<part id="P2">'))
  expect(primary).not.toContain('tempo="96"')
  expect(xml).toContain('tempo="96"')
})

it('positions the following tempo at its cursor when an authored mark overrides the opening tempo', () => {
  const score = parseMusicXml(createCreditImageFixture('control'))
  score.tempo = { bpm: 120, beatUnit: 'quarter' }
  score.tempoEvents = [
    { id: 'later-tempo', measureId: score.parts[0].staves[0].measures[0].id,
      tick: TICKS_PER_QUARTER, bpm: 60, beatUnit: 'quarter' },
    { id: 'opening-tempo', measureId: score.parts[1].staves[0].measures[0].id,
      tick: 0, bpm: 96, beatUnit: 'quarter' }
  ]
  const xml = serializeMusicXml(score)
  const primary = xml.slice(xml.indexOf('<part id="P1">'), xml.indexOf('<part id="P2">'))
  expect(primary).toMatch(/<sound tempo="96"\/>[\s\S]*?<forward>[\s\S]*?<sound tempo="60"\/>[\s\S]*?<backup>/)
  const reopened = parseMusicXml(xml)
  expect(reopened.tempoEvents?.map(({ tick, bpm }) => [tick, bpm])).toEqual([[0,96],[TICKS_PER_QUARTER,60]])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
})
