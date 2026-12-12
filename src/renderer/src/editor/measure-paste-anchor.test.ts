import { expect, it } from 'vitest'
import { TICKS_PER_QUARTER as T, applyScoreCommand, createDuration, createMeasure, createNote, createRest, createTimePosition } from '../../../score-core'
import { createCrossbarRangeFixture } from '../../../testing/crossbar-range-fixture'
import { createMultiMeasureTupletFixture } from '../../../testing/multi-measure-tuplet-fixture'
import {
  buildFilteredRangePasteResult, buildRangeClipboard, createEventSelection, createMeasureSelection, createRangeSelection
} from './editor-state'

const bars = (score: ReturnType<typeof createMultiMeasureTupletFixture>) => score.parts[0].staves[0].measures
const wholeClip = (score: ReturnType<typeof createMultiMeasureTupletFixture>) =>
  buildRangeClipboard(score, createRangeSelection(score, 'inner-0', 'b-space')!)!
const ids = () => {
  let index = 0
  return () => 'paste-' + ++index
}

it('pastes a complete pair of measures from a background selection just like the old first-event anchor', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const clipboard = wholeClip(score)
  const target = createMeasureSelection(score, 'target-a')
  const result = buildFilteredRangePasteResult(score, target, clipboard, ids(), {})
  expect(result.replacedMeasureCount).toBe(2)
  const event = createEventSelection(score, 'target-a-full-measure-rest')
  expect(result).toEqual(buildFilteredRangePasteResult(score, event, clipboard, ids(), {}))
  const explicit = createRangeSelection(score, 'target-a-full-measure-rest', 'target-b-full-measure-rest')!
  const explicitResult = buildFilteredRangePasteResult(score, explicit, clipboard, ids(), {})
  expect(explicitResult.command).toEqual(result.command)
  expect(explicitResult.replacedMeasureCount).toBe(result.replacedMeasureCount)
  const pasted = applyScoreCommand(score, result.command!)
  expect(bars(pasted.score).slice(2).map(bar => bar.voices[0].tuplets?.length)).toEqual([2, 1])
  expect(bars(pasted.score).map(bar => bar.voices[1])).toEqual(bars(score).map(bar => bar.voices[1]))
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(score)
})

it('reports the first mismatched length and a run with too few measures', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const clipboard = wholeClip(score)
  const target = createMeasureSelection(score, 'target-b')
  expect(buildFilteredRangePasteResult(score, target, clipboard, ids(), {}))
    .toEqual({ pasteBlockedBy: 'measure-run-target' })
  const last = bars(score)[3]
  last.timeSignature = { beats: 3, beatType: 4 }
  last.voices[1].events[0].duration = createDuration('half', 1)
  expect(buildFilteredRangePasteResult(score, createMeasureSelection(score, 'target-a'), clipboard, ids(), {}))
    .toEqual({ mismatchedMeasureIndex: 1 })
})

it('requires the full selection filter for a measure anchor and an explicit range for a partial source', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const target = createMeasureSelection(score, 'target-a')
  expect(buildFilteredRangePasteResult(score, target, wholeClip(score), ids(), { eventTypes: 'rests' }))
    .toEqual({ pasteBlockedBy: 'filtered-measure-start' })

  const partial = createCrossbarRangeFixture()
  const selection = createRangeSelection(partial, 'inner-0', 'b-4')!
  const clipboard = buildRangeClipboard(partial, selection)!
  const first = createMeasureSelection(partial, 'target-a')
  expect(buildFilteredRangePasteResult(partial, first, clipboard, ids(), {}))
    .toEqual({ pasteBlockedBy: 'crossbar-selection' })
  expect(buildFilteredRangePasteResult(partial, first, clipboard, ids(), { eventTypes: 'rests' }))
    .toEqual({ pasteBlockedBy: 'crossbar-selection' })
})

it('uses the selected second voice for every measure and protects a missing voice', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const clipboard = wholeClip(score)
  const selected = createMeasureSelection(score, 'target-a')
  const target = { ...selected, address: { ...selected.address!, voiceId: 'voice-2' } }
  const result = buildFilteredRangePasteResult(score, target, clipboard, ids(), {})
  expect(result.command).toBeDefined()
  const pasted = applyScoreCommand(score, result.command!).score
  expect(bars(pasted).map(bar => bar.voices[0])).toEqual(bars(score).map(bar => bar.voices[0]))
  expect(bars(pasted).slice(2).map(bar => bar.voices[1].tuplets?.length)).toEqual([2, 1])
  expect(pasted.hairpins).toContainEqual(expect.objectContaining({
    endTime: expect.objectContaining({ measureId: 'target-b', voiceId: 'voice-2' })
  }))
  const absent = { ...target, address: { ...target.address, voiceId: 'voice-3' } }
  expect(buildFilteredRangePasteResult(score, absent, clipboard, ids(), {}))
    .toEqual({ pasteBlockedBy: 'measure-run-target' })
  bars(score)[3].voices.pop()
  expect(buildFilteredRangePasteResult(score, target, clipboard, ids(), {}))
    .toEqual({ pasteBlockedBy: 'measure-run-target' })
})

it('keeps destination span IDs when the same clipboard is pasted again by selecting the first measure', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const clipboard = wholeClip(score)
  const target = createMeasureSelection(score, 'target-a')
  let index = 0
  const nextId = () => 'repeat-' + ++index
  const first = applyScoreCommand(score, buildFilteredRangePasteResult(score, target, clipboard, nextId, {}).command!)
  const second = buildFilteredRangePasteResult(first.score, target, clipboard, nextId, {})
  expect(second).toMatchObject({
    reconnectedSlurCount: 1, reconnectedHairpinCount: 1, reusedSlurCount: 1, reusedHairpinCount: 1
  })
  const repeated = applyScoreCommand(first.score, second.command!)
  expect(repeated.score.slurs?.map(span => span.id)).toEqual(first.score.slurs?.map(span => span.id))
  expect(repeated.score.hairpins?.map(span => span.id)).toEqual(first.score.hairpins?.map(span => span.id))
  expect(applyScoreCommand(repeated.score, repeated.undo).score).toEqual(first.score)
})

it('protects a target hairpin starting inside the run and ending in the next unselected measure', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  bars(score).push(createMeasure({ id: 'outside', number: 5 }))
  score.hairpins!.push({
    id: 'outside-hairpin', type: 'crescendo', startEventId: 'target-b-full-measure-rest',
    endTime: { measureId: 'outside', voiceId: 'voice-1', tick: T }
  })
  const target = createMeasureSelection(score, 'target-a')
  expect(buildFilteredRangePasteResult(score, target, wholeClip(score), ids(), {})).toEqual({ blockedBySpanAnchor: true })
})

it('counts a complete replacement from the target and preserves an unselected edge in a longer bar', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const clipboard = wholeClip(score)
  const firstTarget = bars(score)[2]
  firstTarget.timeSignature = { beats: 4, beatType: 4 }
  firstTarget.voices[1].events[0].duration = createDuration('whole')
  const unselected = createNote({ id: 'unselected-head', pitch: { step: 'D', octave: 4 } })
  firstTarget.voices[0].events = [
    unselected,
    createRest({ id: 'target-a-tail', position: createTimePosition(T), duration: createDuration('half', 1) })
  ]
  const selection = createRangeSelection(score, 'target-a-tail', 'target-b-full-measure-rest')!
  const result = buildFilteredRangePasteResult(score, selection, clipboard, ids(), {})
  expect(result.command).toBeDefined()
  expect(result.replacedMeasureCount).toBeUndefined()
  const pasted = applyScoreCommand(score, result.command!)
  expect(bars(pasted.score)[2].voices[0].events[0]).toEqual(unselected)
  expect(bars(pasted.score)[2].voices[0].events[1].position.tick).toBe(T)
  expect(bars(pasted.score).map(bar => bar.voices[1])).toEqual(bars(score).map(bar => bar.voices[1]))
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(score)
})

it('keeps a backwards target anchored at the last bar when the filter retains every target', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const target = createRangeSelection(score, 'target-b-full-measure-rest', 'target-a-full-measure-rest')!
  const result = buildFilteredRangePasteResult(score, target, wholeClip(score), ids(), { eventTypes: 'rests' })
  const pasted = applyScoreCommand(score, result.command!).score
  const eventIds = bars(pasted).slice(2).flatMap(bar => bar.voices[0].events.map(event => event.id))
  expect(result.pastedSelection).toEqual({
    type: 'range', anchorEventId: eventIds.at(-1), focusEventId: eventIds[0], eventIds,
    address: target.address
  })
})
