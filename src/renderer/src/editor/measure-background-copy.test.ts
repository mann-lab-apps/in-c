import { expect, it } from 'vitest'
import { TICKS_PER_QUARTER as T, applyScoreCommand, createDuration, createRest } from '../../../score-core'
import { createMeasureBackgroundCopyFixture } from '../../../testing/measure-background-copy-fixture'
import {
  buildFilteredRangeCopyResult, buildFilteredRangePasteResult, buildRangeClipboard,
  createEventSelection, createMeasureSelection, createRangeSelection
} from './editor-state'

const bars = (score: ReturnType<typeof createMeasureBackgroundCopyFixture>) => score.parts[0].staves[0].measures
const ids = () => {
  let index = 0
  return () => 'pasted-' + ++index
}

it('copies one complete measure from its background and pastes the selected voice into an equal-length measure', () => {
  const score = createMeasureBackgroundCopyFixture()
  const source = createMeasureSelection(score, 'source-a')
  const clipboard = buildRangeClipboard(score, source)
  expect(clipboard).toMatchObject({ measureDurations: [3 * T], eventCount: 7, sourceMeasureIds: ['source-a'] })
  const target = createMeasureSelection(score, 'target-a')
  const result = buildFilteredRangePasteResult(score, target, clipboard!, ids(), {})
  const legacy = createEventSelection(score, 'target-a-full-measure-rest')
  expect(result).toEqual(buildFilteredRangePasteResult(score, legacy, clipboard!, ids(), {}))
  const pasted = applyScoreCommand(score, result.command!)
  const voice = bars(pasted.score)[2].voices[0]
  expect(voice.tuplets?.map(group => group.actualNotes)).toEqual([3, 3])
  expect(pasted.score.slurs?.at(-1)).toMatchObject({ startEventId: voice.events[0].id, endEventId: voice.events[6].id })
  expect(pasted.score.hairpins?.at(-1)).toMatchObject({
    startEventId: voice.events[4].id,
    endTime: { measureId: 'target-a', voiceId: 'voice-1', tick: 2 * T }
  })
  expect(pasted.score.dynamics).toEqual(score.dynamics)
  expect(bars(pasted.score)[2].voices[1]).toEqual(bars(score)[2].voices[1])
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(score)
})

it('pastes a background-copied measure over an explicit partial range and shifts the hairpin end', () => {
  const score = createMeasureBackgroundCopyFixture()
  const clipboard = buildRangeClipboard(score, createMeasureSelection(score, 'source-a'))
  expect(clipboard).toBeDefined()
  const wholeTarget = createMeasureSelection(score, 'target-b')
  expect(buildFilteredRangePasteResult(score, wholeTarget, clipboard!, ids(), {}))
    .toEqual({ mismatchedMeasureIndex: 0 })
  const range = createRangeSelection(score, 'target-b-1', 'target-b-3')!
  const result = buildFilteredRangePasteResult(score, range, clipboard!, ids(), {})
  const pasted = applyScoreCommand(score, result.command!)
  const voice = bars(pasted.score)[3].voices[0]
  expect(voice.events[0]).toEqual(bars(score)[3].voices[0].events[0])
  expect(voice.events[1].position.tick).toBe(T)
  expect(pasted.score.hairpins?.at(-1)).toMatchObject({
    startEventId: voice.events[5].id,
    endTime: { measureId: 'target-b', voiceId: 'voice-1', tick: 3 * T }
  })
})

it('replaces one matching event within a longer measure when it covers the entire clipboard length', () => {
  const score = createMeasureBackgroundCopyFixture()
  const target = bars(score)[3].voices[0]
  const preserved = target.events[0]
  target.events = [preserved, createRest({
    id: 'three-beat-slot', position: { tick: T }, duration: createDuration('half', 1)
  })]
  const clipboard = buildRangeClipboard(score, createMeasureSelection(score, 'source-a'))!
  const result = buildFilteredRangePasteResult(score, createEventSelection(score, 'three-beat-slot'), clipboard, ids(), {})
  expect(result.command).toBeDefined()
  const pasted = applyScoreCommand(score, result.command!).score
  expect(bars(pasted)[3].voices[0].events[0]).toEqual(preserved)
  expect(bars(pasted)[3].voices[0].events[1].position.tick).toBe(T)
  expect(pasted.hairpins?.at(-1)?.endTime?.tick).toBe(3 * T)
})

it('copies the specified voice and protects rhythmic events excluded by the filter', () => {
  const score = createMeasureBackgroundCopyFixture()
  const source = createMeasureSelection(score, 'source-a')
  expect(buildFilteredRangeCopyResult(score, source, { eventTypes: 'notes' }))
    .toEqual({ blockedBy: 'filtered-measure-run' })
  const peer = { ...source, address: { ...source.address!, voiceId: 'voice-2' } }
  const clipboard = buildFilteredRangeCopyResult(score, peer, { eventTypes: 'notes' }).clipboard
  expect(clipboard?.events.map(({ event }) => event.id)).toEqual(['peer-source-a'])
  expect(clipboard?.slurs).toBeUndefined()
  expect(clipboard?.hairpins).toBeUndefined()
})

it.each(['slur', 'tie'] as const)('protects the %s reaching the next measure', kind => {
  const score = createMeasureBackgroundCopyFixture()
  if (kind === 'slur') {
    score.slurs!.push({ id: 'outside', startEventId: 'tie-from', endEventId: 'tie-to' })
  } else {
    const first = bars(score)[0].voices[0].events.at(-1)!
    const second = bars(score)[1].voices[0].events[0]
    if (first.type !== 'note' || second.type !== 'note') throw new Error('expected note endpoints')
    first.ties = { start: true }
    second.ties = { stop: true }
  }
  expect(buildFilteredRangeCopyResult(score, createMeasureSelection(score, 'source-a'), {}))
    .toEqual({ blockedBy: kind === 'slur' ? 'measure-span-anchor' : 'tie-boundary' })
})
