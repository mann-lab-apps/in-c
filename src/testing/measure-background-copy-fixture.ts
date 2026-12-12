import { TICKS_PER_QUARTER as T, createNote, createTimePosition } from '../score-core'
import { createMultiMeasureTupletFixture } from './multi-measure-tuplet-fixture'

export function createMeasureBackgroundCopyFixture() {
  const score = createMultiMeasureTupletFixture({ nested: true })
  score.title = '마디 배경에서 한 성부 복사'
  const [a, b, , targetB] = score.parts[0].staves[0].measures
  for (const voice of [a.voices[0], b.voices[0]]) {
    for (const event of voice.events) if (event.type === 'note') delete event.ties
  }
  targetB.voices[0].events = Array.from({ length: 4 }, (_, i) => createNote({
    id: 'target-b-' + i, pitch: { step: 'A', octave: 4 }, position: createTimePosition(i * T)
  }))
  score.slurs = [{ id: 'source-slur', startEventId: 'inner-0', endEventId: 'tie-from' }]
  score.hairpins = [{
    id: 'source-hairpin', type: 'crescendo', startEventId: 'a-2',
    endTime: { measureId: 'source-a', voiceId: 'voice-1', tick: 2 * T }
  }]
  score.dynamics = [{ id: 'source-dynamic', measureId: 'source-a', value: 'p' },
    { id: 'target-dynamic', measureId: 'target-a', value: 'f' }]
  return score
}
