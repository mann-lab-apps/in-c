import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../../project/schema'
import {
  TICKS_PER_QUARTER as T, applyScoreCommand, validateMeasureRhythm, voiceEventDurationTicks
} from '../../../score-core'
import { createPartialBarRestFixture } from '../../../testing/partial-bar-rest-fixture'
import {
  buildFilteredRangePasteResult, buildRangeClipboard, buildRangePasteResult, createEventSelection, createMeasureSelection,
  createRangeSelection
} from './editor-state'

const bars = (score: ReturnType<typeof createPartialBarRestFixture>) => score.parts[0].staves[0].measures

function fixture() {
  const score = createPartialBarRestFixture()
  score.hairpins = [{
    id: 'rest-hairpin', type: 'diminuendo', startEventId: 'source-rest',
    endEventId: 'source-rest', endAnchor: 'release', engraving: { offsetY: -2 }
  }]
  return score
}

it('copies a single full-measure rest using the source meter and fills an equal-length selected voice', () => {
  const score = fixture()
  const target = bars(score)[3]
  target.timeSignature = { beats: 10, beatType: 8 }
  target.voices[0].events.pop()
  const copied = buildRangeClipboard(score, createEventSelection(score, 'source-rest'))
  expect(copied?.durationTicks).toBe(5 * T)
  expect(copied?.eventCount).toBe(1)
  let id = 0
  const result = buildRangePasteResult(score, createMeasureSelection(score, target.id), copied!, () => 'whole-rest-' + ++id)
  expect(result.command).toBeDefined()
  const pasted = applyScoreCommand(score, result.command!)
  const measure = bars(pasted.score)[3]
  expect(measure.timeSignature).toEqual(target.timeSignature)
  expect(measure.voices[0].events).toMatchObject([{ id: 'whole-rest-1', type: 'rest', fullMeasure: true }])
  expect(measure.voices[1]).toEqual(target.voices[1])
  expect(voiceEventDurationTicks(measure.voices[0].events[0], measure)).toBe(5 * T)
  expect(validateMeasureRhythm(measure).isExact).toBe(true)
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(score)
})

it('splits a copied rest over a partial range and retains a hairpin release at the same elapsed beat', () => {
  const score = fixture()
  const clipboard = buildRangeClipboard(score, createEventSelection(score, 'source-rest'))
  expect(clipboard).toBeDefined()
  const selection = createRangeSelection(score, 'target-b-1', 'target-b-5')!
  let id = 0
  const result = buildRangePasteResult(score, selection, clipboard!, () => 'part-' + ++id)
  expect(result.pastedEventCount).toBe(2)
  const pasted = applyScoreCommand(score, result.command!)
  const target = bars(pasted.score)[3]
  expect(target.voices[0].events[0]).toEqual(bars(score)[3].voices[0].events[0])
  expect(target.voices[0].events.slice(1).map(event => [event.type, event.position.tick, voiceEventDurationTicks(event, target)]))
    .toEqual([['rest', T, 4 * T], ['rest', 5 * T, T]])
  expect(target.voices[1]).toEqual(bars(score)[3].voices[1])
  expect(pasted.score.hairpins?.at(-1)).toMatchObject({
    startEventId: target.voices[0].events[1].id, engraving: { offsetY: -2 },
    endTime: { measureId: target.id, voiceId: 'voice-1', tick: 6 * T }
  })
  const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(pasted.score)))
  expect(reopened.score.hairpins).toEqual(pasted.score.hairpins)
  const undo = applyScoreCommand(pasted.score, pasted.undo)
  expect(undo.score).toEqual(score)
  expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(pasted.score)
})

it('rejects a wrong-length measure and a filter that trims the explicit destination', () => {
  const score = fixture()
  const clipboard = buildRangeClipboard(score, createEventSelection(score, 'source-rest'))
  expect(clipboard).toBeDefined()
  const measure = createMeasureSelection(score, 'target-b')
  expect(buildRangePasteResult(score, measure, clipboard!, () => 'unused')).toEqual({ pasteBlockedBy: 'rest-length' })
  bars(score)[3].voices[0].events[0] = { type: 'rest', id: 'target-b-0',
    position: { tick: 0 }, duration: { value: 'quarter', dots: 0 } }
  const range = createRangeSelection(score, 'target-b-0', 'target-b-5')!
  expect(buildFilteredRangePasteResult(score, range, clipboard!, () => 'unused', { eventTypes: 'notes' }))
    .toEqual({ pasteBlockedBy: 'filtered-measure-range' })
})

it('preserves the timing of an explicit endpoint even when the copied rest has an out-of-range neighboring span', () => {
  const score = fixture()
  score.hairpins = [
    { id: 'time-end', type: 'crescendo', startEventId: 'source-rest',
      endTime: { measureId: 'source-b', voiceId: 'voice-1', tick: 3 * T } },
    { id: 'outside', type: 'diminuendo', startEventId: 'source-rest', endEventId: 'target-head' }
  ]
  const clipboard = buildRangeClipboard(score, createEventSelection(score, 'source-rest'))
  expect(clipboard?.hairpins).toHaveLength(1)
  const target = createRangeSelection(score, 'target-b-1', 'target-b-5')!
  let id = 0
  const result = buildRangePasteResult(score, target, clipboard!, () => 'mark-' + ++id)
  const pasted = applyScoreCommand(score, result.command!).score
  expect(pasted.hairpins).toContainEqual(score.hairpins[1])
  expect(pasted.hairpins?.at(-1)).toMatchObject({
    startEventId: bars(pasted)[3].voices[0].events[1].id,
    endTime: { measureId: 'target-b', voiceId: 'voice-1', tick: 4 * T }
  })
})

it('keeps the selected second voice and refuses to fall back when that voice is missing', () => {
  const score = fixture()
  const target = bars(score)[3]
  target.timeSignature = { beats: 5, beatType: 4 }
  target.voices[0].events.pop()
  bars(score)[1].voices[0].events[0].fermata = true
  const clipboard = buildRangeClipboard(score, createEventSelection(score, 'source-rest'))!
  const selection = createMeasureSelection(score, target.id)
  const destination = { ...selection, address: { ...selection.address!, voiceId: 'voice-2' } }
  let id = 0
  const result = buildRangePasteResult(score, destination, clipboard, () => 'second-' + ++id)
  const pasted = applyScoreCommand(score, result.command!).score
  expect(bars(pasted)[3].voices[0]).toEqual(target.voices[0])
  expect(bars(pasted)[3].voices[1].events).toMatchObject([{ type: 'rest', fullMeasure: true, fermata: true }])
  const missingVoice = { ...destination, address: { ...destination.address, voiceId: 'voice-3' } }
  expect(buildRangePasteResult(score, missingVoice, clipboard, () => 'unused').command).toBeUndefined()
})

it('keeps a destination slur with one endpoint outside the replacement', () => {
  const score = fixture()
  score.slurs = [{ id: 'retained', startEventId: 'target-b-0', endEventId: 'target-b-2' }]
  const clipboard = buildRangeClipboard(score, createEventSelection(score, 'source-rest'))!
  const target = createRangeSelection(score, 'target-b-1', 'target-b-5')!
  expect(buildRangePasteResult(score, target, clipboard, () => 'unused')).toEqual({ blockedBySpanAnchor: true })
})

it('reuses the timed hairpin created by an earlier paste into the same partial range', () => {
  const score = fixture()
  const clipboard = buildRangeClipboard(score, createEventSelection(score, 'source-rest'))!
  const target = createRangeSelection(score, 'target-b-1', 'target-b-5')!
  let id = 0
  const nextId = () => 'repeat-' + ++id
  const first = applyScoreCommand(score, buildRangePasteResult(score, target, clipboard, nextId).command!).score
  const [, start, end] = bars(first)[3].voices[0].events
  const laterTarget = createRangeSelection(first, start.id, end.id)!
  const repeated = buildRangePasteResult(first, laterTarget, clipboard, nextId)
  expect(repeated.reconnectedHairpinCount).toBe(1)
  expect(repeated.reusedHairpinCount).toBe(1)
  expect(applyScoreCommand(first, repeated.command!).score.hairpins).toHaveLength(2)
})
