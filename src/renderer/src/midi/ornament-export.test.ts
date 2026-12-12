import { expect, it } from 'vitest'
import { createMeasure, createNote, createPart, createScore, createStaff, createVoice, TICKS_PER_QUARTER, type Ornament, type Note, type Score } from '../../../score-core'
import { readTestMidiEvents } from '../../../testing/midi-events'
import { serializeMidiWithReport } from './serialize-midi'
import { createLoopPianoCommands } from '../playback/piano-transport'
import { createPlaybackTimeline } from '../playback/timeline'

function fixture(ornament: Ornament) {
  const decorated = createNote({ id: 'ornament', pitch: { step: 'E', octave: 4 }, ornaments: [ornament] })
  const next = createNote({ id: 'following', pitch: { step: 'A', octave: 4 }, position: { tick: TICKS_PER_QUARTER } })
  const measure = createMeasure({ voices: [createVoice({ id: 'voice-1', events: [decorated, next] })] })
  const score = createScore({ parts: [createPart({ staves: [createStaff({ measures: [measure] })] })] })
  return { score, decorated, measure }
}

function notes(score: Score) {
  const report = serializeMidiWithReport(score)
  return {
    warnings: report.warnings,
    messages: readTestMidiEvents(report.bytes)
      .filter(event => (event.status & 0xf0) === 0x80 || (event.status & 0xf0) === 0x90)
      .map(event => [event.tick, event.status, event.data[0]])
  }
}

it.each([
  ['turn', [[0, 144, 65], [60, 128, 65], [60, 144, 64], [120, 128, 64], [120, 144, 62], [180, 128, 62], [180, 144, 64]]],
  ['mordent', [[0, 144, 64], [60, 128, 64], [60, 144, 62], [120, 128, 62], [120, 144, 64]]],
  ['inverted-mordent', [[0, 144, 64], [60, 128, 64], [60, 144, 65], [120, 128, 65], [120, 144, 64]]]
] as const)('writes the attacks and releases of %s in the real MIDI bytes', (ornament, phrase) => {
  const { score } = fixture(ornament)
  expect(notes(score)).toEqual({ warnings: [], messages: [...phrase, [480, 128, 64], [480, 144, 69], [960, 128, 69]] })
})

function addSecondVoice(measure: ReturnType<typeof createMeasure>, event: Note) {
  measure.voices.push(createVoice({ id: 'voice-2', events: [event] }))
}

it('keeps the sustained note when a lower auxiliary would overlap it on the same channel', () => {
  const { score, decorated, measure } = fixture('mordent')
  addSecondVoice(measure, createNote({ id: 'sustained', pitch: { step: 'D', octave: 4 } }))
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({
    code: 'unsupported-midi-expression', ornament: 'mordent', ornamentOmission: 'overlap',
    path: 'part[1].staff[1].measure[1].voice[1].event[1].ornaments'
  })])
  delete decorated.ornaments
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it('ends an adjacent same-pitch note before the ornament attacks on that tick', () => {
  const { score, measure } = fixture('mordent')
  addSecondVoice(measure, createNote({ id: 'before-auxiliary', pitch: { step: 'D', octave: 4 },
    position: { tick: TICKS_PER_QUARTER / 16 }, duration: { value: '64th', dots: 0 } }))
  const result = notes(score)
  expect(result.warnings).toEqual([])
  expect(result.messages.filter(message => message[2] === 62))
    .toEqual([[30, 144, 62], [60, 128, 62], [60, 144, 62], [120, 128, 62]])
})

it('omits two conflicting auxiliary attacks and attributes the issues to both voices', () => {
  const { score, measure } = fixture('mordent')
  addSecondVoice(measure, createNote({ id: 'other-ornament', pitch: { step: 'C', octave: 4 }, ornaments: ['inverted-mordent'] }))
  const result = notes(score)
  expect(result.warnings.map(warning => [warning.ornament, warning.ornamentOmission])).toEqual([
    ['mordent', 'overlap'], ['inverted-mordent', 'overlap']
  ])
  expect(result.messages.filter(message => message[2] === 62)).toEqual([])
})

it('keeps the principal if a written figure cannot fit into positive MIDI ticks', () => {
  const { score, decorated } = fixture('turn')
  decorated.duration = { value: '64th', dots: 0, tuplet: { actualNotes: 15, normalNotes: 1 } }
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({ ornament: 'turn', ornamentOmission: 'resolution' })])
  delete decorated.ornaments
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it('checks overlaps across tracks already sharing a channel and leaves other channels alone', () => {
  const { score } = fixture('mordent')
  const other = (index: number) => createPart({ id: 'part-' + index, staves: [
    createStaff({ id: 'staff-' + index, measures: [createMeasure({ id: 'other-' + index, voices: [
      createVoice({ events: [createNote({ id: 'hold-' + index, pitch: { step: 'D', octave: 4 } })] })
    ] })] })
  ] })
  score.parts.push(other(2))
  expect(notes(score).warnings).toEqual([])
  for (let index = 3; index <= 16; index++) score.parts.push(other(index))
  expect(notes(score).warnings.map(warning => [warning.code, warning.ornamentOmission])).toEqual([
    ['shared-midi-channel', undefined], ['unsupported-midi-expression', 'overlap']
  ])
})

it('does not let an already omitted figure block a different safe ornament', () => {
  const { score, measure } = fixture('mordent')
  addSecondVoice(measure, createNote({ id: 'safe-ornament', pitch: { step: 'C', octave: 4 }, ornaments: ['inverted-mordent'] }))
  measure.voices.push(createVoice({ id: 'voice-3', events: [
    createNote({ id: 'existing-e', pitch: { step: 'E', octave: 4 } })
  ] }))
  const result = notes(score)
  expect(result.warnings.map(warning => warning.ornament)).toEqual(['mordent'])
  expect(result.messages.filter(message => message[2] === 62)).toEqual([[60, 144, 62], [120, 128, 62]])
})

it('exports the existing short trill attacks and gate times without moving the next note', () => {
  const { score } = fixture('trill')
  const pulses = Array.from({ length: 8 }, (_, index) => [
    [index * 60, 144, index % 2 ? 65 : 64],
    [index * 60 + 53, 128, index % 2 ? 65 : 64]
  ]).flat()
  expect(notes(score)).toEqual({ warnings: [], messages: [...pulses, [480, 144, 69], [960, 128, 69]] })
})

it('does not expand a trill into another voice holding its auxiliary pitch', () => {
  const { score, measure, decorated } = fixture('trill')
  addSecondVoice(measure, createNote({ id: 'held-upper', pitch: { step: 'F', octave: 4 } }))
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({ ornament: 'trill', ornamentOmission: 'overlap' })])
  delete decorated.ornaments
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it('preserves the principal when a trill auxiliary exceeds the MIDI range', () => {
  const { score, decorated } = fixture('trill')
  // G9 is a legal MIDI 127, while its upper auxiliary is outside MIDI.
  decorated.pitch = { step: 'G', octave: 9 }
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({ ornament: 'trill', ornamentOmission: 'pitch-range' })])
  delete decorated.ornaments
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it.each([
  ['16th', 0, undefined, 120, 120, [0, 30, 60, 90]],
  ['16th', 1, undefined, 120, 180, [0, 45, 90, 135]],
  ['16th', 0, { actualNotes: 3, normalNotes: 2 }, 120, 80, [0, 20, 40, 60]],
  ['32nd', 0, undefined, 120, 60, [0, 15, 30, 45]],
  ['32nd', 0, undefined, 150, 60, [0]]
] as const)('fits a %s trill (%i dots, %j) at %i BPM without shifting the next note',
  (value, dots, tuplet, bpm, midiDuration, starts) => {
    const { score, decorated, measure } = fixture('trill')
    score.tempo = { beatUnit: 'quarter', bpm }
    decorated.duration = { value, dots, tuplet }
    measure.voices[0].events[1].position.tick = TICKS_PER_QUARTER * midiDuration / 480

    const result = notes(score)
    expect(result.warnings).toEqual([])
    expect(result.messages.filter(([, status]) => status === 144))
      .toEqual([...starts.map((tick, pulse) => [tick, 144, pulse % 2 ? 65 : 64]), [midiDuration, 144, 69]])
    expect(result.messages.filter(([, status, pitch]) => status === 128 && pitch !== 69).at(-1)?.[0])
      .toBeLessThanOrEqual(midiDuration)
    if (starts.length === 1) expect(result.messages).toContainEqual([midiDuration, 128, 64])
  })

it('keeps the trill spacing when a practice loop ends midway through the note', () => {
  const { score, decorated } = fixture('trill')
  decorated.duration = { value: '16th', dots: 0 }
  const timeline = createPlaybackTimeline(score)
  const commands = createLoopPianoCommands(timeline, 0, .15, 120, {})
  expect(commands.filter(command => command.type === 'on').map(command => [command.time * 2, command.pitch]))
    .toEqual([[0, 64], [1 / 16, 65], [1 / 8, 64]])
  expect(commands.at(-1)?.time).toBe(.075)
})

it('warns instead of extending a trill pulse that collapses to zero MIDI ticks', () => {
  const { score, decorated } = fixture('trill')
  decorated.position.tick = TICKS_PER_QUARTER / 896
  decorated.duration = { value: '64th', dots: 0, tuplet: { actualNotes: 60, normalNotes: 1 } }
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({ ornament: 'trill', ornamentOmission: 'resolution' })])
  delete decorated.ornaments
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it('keeps the principal and the existing warning for an unexpanded chord trill', () => {
  const { score, decorated } = fixture('trill')
  decorated.pitches = [decorated.pitch, { step: 'G', octave: 4 }]
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({
    code: 'unsupported-midi-expression', message: expect.stringContaining('Notated trill is not expanded')
  })])
  delete decorated.ornaments
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it.each([
  ['quarter', 0, undefined, 1, 480, [0, 240]],
  ['eighth', 1, undefined, 2, 360, [0, 60, 120, 180, 240, 300]],
  ['eighth', 0, { actualNotes: 3, normalNotes: 2 }, 3, 160, [0, 20, 40, 60, 80, 100, 120, 140]]
] as const)('exports a %s single-note tremolo (%i dots, %j) with %i strokes',
  (value, dots, tuplet, marks, midiDuration, starts) => {
    const { score, decorated, measure } = fixture('trill')
    delete decorated.ornaments
    decorated.tremolo = { type: 'single', marks }
    decorated.duration = { value, dots, tuplet }
    measure.voices[0].events[1].position.tick = TICKS_PER_QUARTER * midiDuration / 480
    const step = starts[1] - starts[0]
    expect(notes(score)).toEqual({ warnings: [], messages: [
      ...starts.flatMap(tick => [[tick, 144, 64], [tick + Math.round(step * .88), 128, 64]]),
      [midiDuration, 144, 69], [midiDuration + 480, 128, 69]
    ] })
  })

it('keeps the original note and location warning for a tremolo on a shared MIDI key', () => {
  const { score, decorated, measure } = fixture('trill')
  delete decorated.ornaments
  decorated.tremolo = { type: 'single', marks: 2 }
  addSecondVoice(measure, createNote({ id: 'held-principal', pitch: decorated.pitch }))
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({
    ornament: 'tremolo', ornamentOmission: 'overlap', path: 'part[1].staff[1].measure[1].voice[1].event[1].tremolo'
  })])
  delete decorated.tremolo
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it('keeps the highest playable principal in the piano and its MIDI-range auxiliary in the file', () => {
  const { score, decorated } = fixture('trill')
  decorated.pitch = { step: 'C', octave: 8 }
  decorated.duration = { value: '32nd', dots: 0 }
  const timeline = createPlaybackTimeline(score)
  const commands = createLoopPianoCommands(timeline, 0, 1, 120, {})
  expect(commands.map(command => [command.type, command.time, command.pitch]))
    .toEqual([['on', 0, 108], ['off', 1 / 16, 108]])
  const result = notes(score)
  expect(result.warnings).toEqual([])
  expect(result.messages.filter(([tick, status]) => tick < 60 && status === 144).map(message => message[2]))
    .toEqual([108, 110, 108, 110])
})

it.each(['grace', 'tie'] as const)('preserves the existing warning for tremolo with a %s', kind => {
  const { score, decorated, measure } = fixture('trill')
  delete decorated.ornaments
  decorated.tremolo = { type: 'single', marks: 2 }
  if (kind === 'grace') decorated.graceNotes = [{ pitch: { step: 'D', octave: 4 }, slash: true }]
  if (kind === 'tie') {
    decorated.ties = { start: true }
    const next = measure.voices[0].events[1] as Note
    next.pitch = decorated.pitch
    next.ties = { stop: true }
  }

  const result = serializeMidiWithReport(score)
  expect(result.warnings.filter(warning => warning.path.endsWith('.tremolo'))).toEqual([
    expect.objectContaining({ message: expect.stringContaining('is not expanded') })
  ])
  delete decorated.tremolo
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it('preserves eight three-stroke 64th-note tremolo pulses after MIDI tick rounding', () => {
  const { score, decorated, measure } = fixture('trill')
  delete decorated.ornaments
  decorated.tremolo = { type: 'single', marks: 3 }
  decorated.duration = { value: '64th', dots: 0 }
  measure.voices[0].events[1].position.tick = TICKS_PER_QUARTER / 16
  const result = notes(score)
  expect(result.warnings).toEqual([])
  expect(result.messages.filter(([, status]) => status === 144).map(([tick]) => tick))
    .toEqual([0, 4, 8, 11, 15, 19, 23, 26, 30])
  const repeats = result.messages.filter(([, , pitch]) => pitch === 64)
  expect(repeats).toHaveLength(16)
  for (let index = 0; index < repeats.length; index += 2) {
    expect(repeats[index][1]).toBe(144)
    expect(repeats[index + 1][1]).toBe(128)
    expect(repeats[index + 1][0]).toBeGreaterThan(repeats[index][0])
    expect(repeats[index + 1][0]).toBeLessThanOrEqual(repeats[index + 2]?.[0] ?? 30)
  }
})


it('repeats all pitches of a tremolo chord with synchronized attacks and releases', () => {
  const { score, decorated } = fixture('trill')
  delete decorated.ornaments
  decorated.tremolo = { type: 'single', marks: 1 }
  decorated.pitches = [decorated.pitch, { step: 'G', octave: 4 }]
  expect(notes(score)).toEqual({ warnings: [], messages: [
    [0, 144, 64], [0, 144, 67], [211, 128, 64], [211, 128, 67],
    [240, 144, 64], [240, 144, 67], [451, 128, 64], [451, 128, 67],
    [480, 144, 69], [960, 128, 69]
  ] })
})

it('keeps the complete chord if one repeated pitch conflicts with another voice', () => {
  const { score, decorated, measure } = fixture('trill')
  delete decorated.ornaments
  const upper = { step: 'G', octave: 4 } as const
  decorated.tremolo = { type: 'single', marks: 2 }
  decorated.pitches = [decorated.pitch, upper]
  addSecondVoice(measure, createNote({ id: 'held-chord-tone', pitch: upper }))
  const result = serializeMidiWithReport(score)
  expect(result.warnings).toEqual([expect.objectContaining({ ornament: 'tremolo', ornamentOmission: 'overlap' })])
  delete decorated.tremolo
  expect(result.bytes).toEqual(serializeMidiWithReport(score).bytes)
})
