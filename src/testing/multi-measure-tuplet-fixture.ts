import {
  TICKS_PER_QUARTER as T, createDuration, createMeasure, createNote, createPart, createRest, createScore,
  createStaff, createTimePosition, createVoice, durationToTicks, type PitchStep
} from '../score-core'

export function createMultiMeasureTupletFixture({ nested = false } = {}) {
  const quarter = createDuration('quarter')
  const triplet = { actualNotes: 3, normalNotes: 2 }
  const quintuplet = { actualNotes: 5, normalNotes: 4 }
  const group = (name: string, tick: number, ratio: typeof triplet, pitches: (PitchStep | null)[], value: 'eighth' | '16th' = 'eighth') => {
    const duration = { ...createDuration(value), tuplet: ratio }
    const slot = durationToTicks(duration)
    return pitches.map((step, index) => {
      const input = { id: `${name}-${index}`, position: createTimePosition(tick + slot * index), duration }
      return step ? createNote({ ...input, pitch: { step, octave: 4 } }) : createRest(input)
    })
  }
  const a = group('a', 0, triplet, ['C', null, 'D'])
  const inner = nested ? group('inner', 0, { actualNotes: 9, normalNotes: 4 }, ['C', null, 'E'], '16th') : []
  if (nested) a.splice(0, 1, ...inner)
  const b = group('b', T, quintuplet, ['G', 'A', null, 'B', 'C'])
  const threeFour = { beats: 3, beatType: 4 }
  const peer = (id: string, beats: number) => createVoice({ id: 'voice-2', events: [
    createNote({ id, pitch: { step: 'E', octave: 3 },
      duration: beats === 3 ? createDuration('half', 1) : createDuration('whole') })
  ] })
  const sourceA = createMeasure({
    id: 'source-a', number: 1, timeSignature: threeFour, voices: [
      createVoice({
        events: [
          ...a, createRest({ id: 'a-space', position: createTimePosition(T) }),
          createNote({ id: 'tie-from', duration: quarter, position: createTimePosition(2 * T),
            pitch: { step: 'F', octave: 4, alter: 1 }, ties: { start: true } })
        ],
        tuplets: [
          { id: 'triplet', ...triplet, eventIds: a.map(event => event.id) },
          ...(inner.length ? [{ id: 'inner-triplet', parentId: 'triplet', ...triplet, eventIds: inner.map(event => event.id) }] : [])
        ]
      }),
      peer('peer-source-a', 3)
    ]
  })
  const sourceB = createMeasure({
    id: 'source-b', number: 2, voices: [
      createVoice({
        events: [
          createNote({ id: 'tie-to', duration: quarter, pitch: { step: 'F', octave: 4, alter: 1 }, ties: { stop: true } }),
          ...b, createRest({ id: 'b-space', position: createTimePosition(3 * T) })
        ],
        tuplets: [{ id: 'quintuplet', ...quintuplet, eventIds: b.map(event => event.id) }]
      }),
      peer('peer-source-b', 4)
    ]
  })
  const destinationA = createMeasure({ id: 'target-a', number: 3, timeSignature: threeFour })
  const destinationB = createMeasure({ id: 'target-b', number: 4 })
  destinationA.voices.push(peer('peer-target-a', 3))
  destinationB.voices.push(peer('peer-target-b', 4))
  return createScore({
    title: '연속 마디 잇단음표 이동',
    parts: [createPart({ staves: [createStaff({ measures: [sourceA, sourceB, destinationA, destinationB] })] })],
    slurs: [{ id: 'source-slur', startEventId: a[0].id, endEventId: 'b-4' }],
    hairpins: [{ id: 'source-hairpin', startEventId: 'a-2', type: 'crescendo',
      endTime: { measureId: 'source-b', voiceId: 'voice-1', tick: 2 * T } }]
  })
}
