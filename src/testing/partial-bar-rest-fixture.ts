import {
  TICKS_PER_QUARTER as T, createDuration, createFullMeasureRest, createMeasure, createNote,
  createPart, createScore, createStaff, createTimePosition, createVoice
} from '../score-core'

export function createPartialBarRestFixture(restBeats = 5, wholeSource = false) {
  const rest = createFullMeasureRest({ id: 'source-rest' })
  const leadIn = wholeSource ? [] : [createNote({
    id: 'source-head', duration: createDuration('half', 1), pitch: { step: 'A', octave: 4 }
  })]
  const source = createMeasure({ id: 'source-a', number: 1, timeSignature: { beats: wholeSource ? 1 : 4, beatType: 4 },
    voices: [createVoice({ events: [...leadIn,
      createNote({ id: 'source-start', position: createTimePosition(wholeSource ? 0 : 3 * T), pitch: { step: 'G', octave: 4 } })
    ] })] })
  const sourceRest = createMeasure({ id: 'source-b', number: 2, timeSignature: { beats: restBeats, beatType: 4 },
    voices: [createVoice({ events: [rest] })] })
  const target = createMeasure({ id: 'target-a', number: 3, timeSignature: { beats: 3, beatType: 4 },
    voices: [createVoice({ events: [
      createNote({ id: 'target-head', duration: createDuration('half'), pitch: { step: 'C', octave: 5 } }),
      createNote({ id: 'target-start', position: createTimePosition(2 * T), pitch: { step: 'D', octave: 4 } })
    ] })] })
  const targetRest = createMeasure({ id: 'target-b', number: 4, timeSignature: { beats: restBeats + 1, beatType: 4 },
    voices: [
      createVoice({ events: Array.from({ length: restBeats + 1 }, (_, index) => createNote({
        id: 'target-b-' + index, position: createTimePosition(index * T), pitch: { step: 'E', octave: 4 }
      })) }),
      createVoice({ id: 'voice-2', events: [createFullMeasureRest({ id: 'other-voice-rest' })] })
    ] })
  return createScore({ title: '부분 범위에 온마디 쉼표 붙여넣기',
    parts: [createPart({ staves: [createStaff({ measures: [source, sourceRest, target, targetRest] })] })],
    hairpins: [{ id: 'rest-release', type: 'crescendo', startEventId: 'source-start',
      endEventId: rest.id, endAnchor: 'release', engraving: { height: 2 } }]
  })
}
