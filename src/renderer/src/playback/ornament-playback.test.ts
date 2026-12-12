import { expect, it } from 'vitest'
import { createMeasure, createNote, createPart, createRest, createScore, createStaff, createVoice, durationToTicks, TICKS_PER_QUARTER, type DurationValue, type Ornament } from '../../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../../project/schema'
import { parseMusicXml, serializeMusicXml } from '../../../musicxml'
import { serializeMidiWithReport } from '../midi/serialize-midi'
import { collectPianoPitches } from './piano-cache-plan'
import { createLoopPianoCommands, createPianoCommands } from './piano-transport'
import { createPlaybackTimeline } from './timeline'

function figure(value: DurationValue = 'quarter', ornament: Ornament = 'turn') {
  const length = durationToTicks({ value, dots: 0 })
  const turn = createNote({ id: 'turn', pitch: { step: 'E', octave: 4 }, duration: { value, dots: 0 }, ornaments: [ornament] })
  const next = createNote({ id: 'next', pitch: { step: 'A', octave: 4 }, position: { tick: length } })
  const voice = createVoice({ events: [turn, next] })
  const measure = createMeasure({ voices: [voice] })
  const score = createScore({ parts: [createPart({ staves: [createStaff({ measures: [measure] })] })] })
  return { score, turn, next, voice, measure }
}

function attacks(score: ReturnType<typeof createScore>) {
  return createPianoCommands(createPlaybackTimeline(score), 0, 120, {})
    .filter(command => command.type === 'on').map(command => [command.time * 2, command.pitch])
}

it.each([['quarter', 1], ['half', 2], ['16th', .25]] as const)(
  'plays an ordered turn inside a %s note and leaves the next onset intact', (value, length) => {
    const { score } = figure(value)
    const subdivision = Math.min(.125, length / 4)
    expect(attacks(score)).toEqual([[0, 65], [subdivision, 64], [2 * subdivision, 62], [3 * subdivision, 64], [length, 69]])
    const timeline = createPlaybackTimeline(score)
    const turnCommands = createPianoCommands(timeline, 0, 120, {}).filter(command => command.id.startsWith('0:'))
    expect(Math.max(...turnCommands.map(command => command.time))).toBe(length / 2)
    expect(collectPianoPitches(timeline)).toEqual(expect.arrayContaining([62, 64, 65, 69]))
  }
)

it('uses the key, the preceding natural and written-pitch transposition at every repeat', () => {
  const { score, turn, next, voice, measure } = figure()
  measure.keySignature = { fifths: 2 }
  measure.transposition = { chromatic: -2, diatonic: -1 }
  measure.repeat = { start: true, end: true, times: 2 }
  turn.position.tick = TICKS_PER_QUARTER
  next.position.tick = 2 * TICKS_PER_QUARTER
  expect(attacks(score)).toEqual([[1, 64], [1.125, 62], [1.25, 60], [1.375, 62], [2, 67],
    [5, 64], [5.125, 62], [5.25, 60], [5.375, 62], [6, 67]])
  const natural = createNote({ id: 'natural', pitch: { step: 'F', alter: 0, octave: 4 } })
  voice.events.unshift(natural)
  expect(attacks(score)).toEqual([[0, 63], [1, 63], [1.125, 62], [1.25, 60], [1.375, 62], [2, 67],
    [4, 63], [5, 63], [5.125, 62], [5.25, 60], [5.375, 62], [6, 67]])
})

it('clips a turn at the loop boundary without restarting or re-spacing it', () => {
  const { score } = figure()
  const timeline = createPlaybackTimeline(score)
  const commands = createLoopPianoCommands(timeline, .15, .3, 120, {})
  expect(commands.filter(command => command.type === 'on').map(command => command.pitch)).toEqual([64, 62])
  expect(Math.max(...commands.map(command => command.time))).toBeCloseTo(.075)
})

it('preserves the turn and performance on Native and MusicXML round trips and exports the MIDI figure', () => {
  const { score, turn, voice } = figure()
  voice.events.push(createRest({ id: 'final-rest', position: { tick: 2 * TICKS_PER_QUARTER }, duration: { value: 'half', dots: 0 } }))
  expect(attacks(decodeNativeProject(encodeNativeProject(createNativeProject(score))).score)).toEqual(attacks(score))
  expect(attacks(parseMusicXml(serializeMusicXml(score)))).toEqual(attacks(score))
  const report = serializeMidiWithReport(score)
  expect(report.warnings).toEqual([])
  delete turn.ornaments
  expect(report.bytes).not.toEqual(serializeMidiWithReport(score).bytes)
})


it('keeps the original chord or piano-edge note playable and omits the unperformed MIDI warning', () => {
  const chord = figure()
  chord.turn.pitches = [{ step: 'E', octave: 4 }, { step: 'G', octave: 4 }]
  expect(attacks(chord.score)).toEqual([[0, 64], [0, 67], [1, 69]])
  expect(serializeMidiWithReport(chord.score).warnings).toEqual([])

  const edge = figure()
  edge.turn.pitch = { step: 'A', octave: 0 }
  expect(attacks(edge.score)).toEqual([[0, 21], [1, 69]])
  expect(serializeMidiWithReport(edge.score).warnings).toEqual([])
  edge.turn.pitch = { step: 'C', octave: 8 }
  expect(attacks(edge.score)).toEqual([[0, 108], [1, 69]])
})

it('does not redecorate a tied chain or combine an overlay with its current trill', () => {
  const tied = figure()
  tied.turn.ties = { start: true }
  tied.next.pitch = tied.turn.pitch
  tied.next.ties = { stop: true }
  expect(attacks(tied.score)).toEqual([[0, 64]])

  const multiple = figure()
  multiple.turn.ornaments = ['turn', 'trill']
  const existing = attacks(multiple.score)
  multiple.turn.ornaments = ['trill']
  expect(attacks(multiple.score)).toEqual(existing)
})


it.each([['mordent', 62], ['inverted-mordent', 65]] as const)(
  'plays %s with the appropriate neighbour and preserves the next attack', (ornament, neighbour) => {
    const { score } = figure('quarter', ornament)
    expect(attacks(score)).toEqual([[0, 64], [.125, neighbour], [.25, 64], [1, 69]])
    expect(collectPianoPitches(createPlaybackTimeline(score))).toEqual(expect.arrayContaining([64, neighbour]))
    const short = figure('16th', ornament)
    expect(attacks(short.score)).toEqual([[0, 64], [1 / 12, neighbour], [1 / 6, 64], [.25, 69]])
  }
)

it.each([['mordent', 'D', -1, 59], ['inverted-mordent', 'F', 0, 63]] as const)(
  'uses the active accidental and transposition for %s on both repeat passes', (ornament, step, alter, neighbour) => {
    const { score, turn, next, voice, measure } = figure('quarter', ornament)
    measure.keySignature = { fifths: ornament === 'mordent' ? -1 : 2 }
    measure.transposition = { chromatic: -2, diatonic: -1 }
    measure.repeat = { start: true, end: true, times: 2 }
    voice.events.unshift(createNote({ id: 'accidental', pitch: { step, alter, octave: 4 } }))
    turn.position.tick = TICKS_PER_QUARTER
    next.position.tick = 2 * TICKS_PER_QUARTER
    expect(attacks(score)).toEqual([[0, neighbour], [1, 62], [1.125, neighbour], [1.25, 62], [2, 67],
      [4, neighbour], [5, 62], [5.125, neighbour], [5.25, 62], [6, 67]])
  }
)

it.each(['mordent', 'inverted-mordent'] as const)(
  'preserves %s through Native and MusicXML and expands the MIDI figure', ornament => {
    const { score, turn, voice } = figure('quarter', ornament)
    voice.events.push(createRest({
      id: 'closing-rest', position: { tick: 2 * TICKS_PER_QUARTER }, duration: { value: 'half', dots: 0 }
    }))
    const native = decodeNativeProject(encodeNativeProject(createNativeProject(score))).score
    const xml = parseMusicXml(serializeMusicXml(score))
    const expected = attacks(score)
    expect(attacks(native)).toEqual(expected)
    expect(attacks(xml)).toEqual(expected)
    const midi = serializeMidiWithReport(score)
    expect(midi.warnings).toEqual([])
    delete turn.ornaments
    expect(serializeMidiWithReport(score).bytes).not.toEqual(midi.bytes)
  }
)

it('keeps the existing timing when a practice loop clips a mordent', () => {
  const { score } = figure('quarter', 'mordent')
  const commands = createLoopPianoCommands(createPlaybackTimeline(score), .15, .3, 120, {})
  expect(commands.filter(command => command.type === 'on').map(command => command.pitch)).toEqual([62, 64])
  expect(Math.max(...commands.map(command => command.time))).toBeCloseTo(.075)
})

it.each([
  ['A', 0, 'mordent', [21]],
  ['A', 0, 'inverted-mordent', [21, 23, 21]],
  ['C', 8, 'mordent', [108, 107, 108]],
  ['C', 8, 'inverted-mordent', [108]]
] as const)('keeps %s%s playable with %s at a piano sample boundary', (step, octave, ornament, expected) => {
  const { score, turn } = figure('quarter', ornament)
  turn.pitch = { step, octave }
  const timeline = createPlaybackTimeline(score)
  const pitches = attacks(score).filter(([beat]) => beat < 1).map(([, pitch]) => pitch)
  expect(pitches).toEqual(expected)
  expect(collectPianoPitches(timeline)).toEqual([...new Set([...expected, 69])])
  expect(serializeMidiWithReport(score).warnings).toEqual([])
})
