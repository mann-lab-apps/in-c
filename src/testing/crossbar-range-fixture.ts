import {
  TICKS_PER_QUARTER as T, createDuration, createNote, createRest, createTimePosition
} from '../score-core'
import { createMultiMeasureTupletFixture } from './multi-measure-tuplet-fixture'

export function createCrossbarRangeFixture() {
  const score = createMultiMeasureTupletFixture({ nested: true })
  score.title = '마디 경계를 넘는 부분 범위'
  const [a, b, targetA, targetB] = score.parts[0].staves[0].measures
  a.timeSignature = { beats: 4, beatType: 4 }
  a.voices[1].events[0].duration = createDuration('whole')
  a.voices[0].events = [
    createNote({ id: 'source-a-head', duration: createDuration('half'), pitch: { step: 'A', octave: 4 } }),
    ...a.voices[0].events.slice(0, 5).map(event => ({
      ...event, position: createTimePosition(event.position.tick + 2 * T)
    })),
    { ...a.voices[0].events.at(-1)!, position: createTimePosition(3 * T) }
  ]
  b.voices[0].events[b.voices[0].events.length - 1] = createNote({
    id: 'source-b-tail', position: createTimePosition(3 * T), pitch: { step: 'B', octave: 4 }
  })
  targetA.voices[0].events = [
    createNote({ id: 'target-a-head', pitch: { step: 'D', octave: 4 } }),
    createRest({ id: 'target-a-start', position: createTimePosition(T) }),
    createRest({ id: 'target-a-end', position: createTimePosition(2 * T) })
  ]
  targetB.voices[0].events = [
    ...Array.from({ length: 3 }, (_, i) => createRest({ id: `target-b-${i}`, position: createTimePosition(i * T) })),
    createNote({ id: 'target-b-tail', position: createTimePosition(3 * T), pitch: { step: 'E', octave: 4 } })
  ]
  score.hairpins!.push({
    id: 'same-bar-hairpin', startEventId: 'inner-0', type: 'diminuendo',
    endTime: { measureId: 'source-a', voiceId: 'voice-1', tick: 3 * T }
  })
  return score
}
