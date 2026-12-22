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

it.each(['aligned', 'pickup', 'renumbered'] as const)('copies a numbered tempo only to the same musical position (%s)', kind => {
  const source = createCreditImageFixture('control')
  const offset = source.indexOf('<part id="P2">')
  let secondary = source.slice(offset)
  if (kind === 'pickup') secondary = secondary
    .replace('<measure number="1">', '<measure number="1" implicit="yes">')
    .replace('<duration>16</duration><type>whole</type>', '<duration>8</duration><type>half</type>')
  if (kind === 'renumbered') secondary = secondary
    .replace('<measure number="2">', '<measure number="9">')
    .replace('<measure number="1">', '<measure number="2">')
  const score = parseMusicXml(source.slice(0, offset) + secondary)
  // A native measure ID can itself be the generic MusicXML reference.
  score.parts[0].staves[0].measures[1].id = 'measure-2'
  score.tempoEvents = [{
    id: 'primary', measureId: 'measure-2', tick: 0, bpm: 145, beatUnit: 'quarter'
  }]
  const original = structuredClone(score)
  const xml = serializeMusicXml(score)
  const split = xml.indexOf('<part id="P2">')
  expect(xml.slice(0, split)).toContain('tempo="145"')
  expect(xml.slice(split).includes('tempo="145"')).toBe(kind === 'aligned')
  expect(serializeMidi(parseMusicXml(xml))).toEqual(serializeMidi(score))
  expect(score).toEqual(original)
})

it('keeps the complete tempo stack on aligned parts when aliases and concrete IDs mix', () => {
  const score = parseMusicXml(createCreditImageFixture('control'))
  const [first, second] = score.parts.map(part => part.staves[0].measures[0])
  first.id = 'primary-one'
  score.tempoEvents = [
    { id: 'earlier', measureId: 'measure-1', tick: 0, bpm: 96, beatUnit: 'quarter' },
    { id: 'latest', measureId: second.id, tick: 0, bpm: 152, beatUnit: 'quarter', transparent: true }
  ]
  const xml = serializeMusicXml(score)
  const parts = xml.split(/<part id="P[12]">/).slice(1)
  expect(parts.map(part => [...part.matchAll(/<sound tempo="(\d+)"/g)].map(match => match[1])))
    .toEqual([['96', '152'], ['96', '152']])
  expect(serializeMidi(parseMusicXml(xml))).toEqual(serializeMidi(score))
})
