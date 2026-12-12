import { expect, it } from 'vitest'
import { TICKS_PER_QUARTER as T, applyScoreCommand, collectTiePairs, createNote, resolveNotePitch, validateVoiceTuplets } from '../../../score-core'
import { createCrossbarRangeFixture } from '../../../testing/crossbar-range-fixture'
import {
  buildCompleteMeasureCutResult, buildFilteredRangeCopyResult, buildFilteredRangePasteResult, buildRangeClipboard, buildRangePasteResult,
  captureCutClipboard, createRangeSelection
} from './editor-state'

const bars = (score: ReturnType<typeof createCrossbarRangeFixture>) => score.parts[0].staves[0].measures

it.each(['copy', 'cut'] as const)('preserves a mid-bar phrase and its spans during a cross-bar %s', operation => {
  const score = createCrossbarRangeFixture()
  const source = createRangeSelection(score, 'inner-0', 'b-4')!
  const copied = buildRangeClipboard(score, source)
  expect(copied?.measureDurations).toEqual([2 * T, 3 * T])
  const clipboard = operation === 'cut' ? captureCutClipboard(score, copied!) : copied!
  const cut = operation === 'cut' ? applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!) : undefined
  const beforePaste = cut?.score ?? score
  if (cut) {
    for (const [bar, events] of [bars(score)[0].voices[0].events.slice(1), bars(score)[1].voices[0].events.slice(0, -1)].entries()) {
      const cleared = bars(cut.score)[bar].voices[0].events
      const affected = bar === 0 ? cleared.slice(1) : cleared.slice(0, -1)
      expect(affected.map(({ type, position, duration }) => [type, position, duration]))
        .toEqual(events.map(({ position, duration }) => ['rest', position, duration]))
    }
    expect(cut.score.hairpins).toEqual([])
    expect(cut.score.slurs).toEqual([])
    expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
  }
  const target = createRangeSelection(beforePaste, 'target-a-start', 'target-b-2')!
  let id = 0
  const result = buildRangePasteResult(beforePaste, target, clipboard, () => `paste-${++id}`)
  const pasted = applyScoreCommand(beforePaste, result.command!)
  const after = bars(pasted.score)
  expect(after[0].voices[0].events[0]).toEqual(bars(score)[0].voices[0].events[0])
  expect(after[1].voices[0].events.at(-1)).toEqual(bars(score)[1].voices[0].events.at(-1))
  expect(after[2].voices[0].events[0]).toEqual(bars(score)[2].voices[0].events[0])
  expect(after[3].voices[0].events.at(-1)).toEqual(bars(score)[3].voices[0].events.at(-1))
  expect(after.map(bar => bar.voices[1])).toEqual(bars(score).map(bar => bar.voices[1]))
  expect(after.map(bar => validateVoiceTuplets(bar.voices[0]))).toEqual([[], [], [], []])
  const [a, b] = after.slice(2).map(bar => bar.voices[0].events)
  expect(collectTiePairs(pasted.score)).toContainEqual({ fromEventId: a.at(-1)!.id, toEventId: b[0].id })
  expect(pasted.score.slurs).toContainEqual(expect.objectContaining({ startEventId: a[1].id, endEventId: b[5].id }))
  expect(pasted.score.hairpins).toContainEqual(expect.objectContaining({
    startEventId: a[1].id, endTime: { measureId: 'target-a', voiceId: 'voice-1', tick: 2 * T }
  }))
  expect(pasted.score.hairpins).toContainEqual(expect.objectContaining({
    startEventId: a[5].id, endTime: { measureId: 'target-b', voiceId: 'voice-1', tick: 2 * T }
  }))
  const undo = applyScoreCommand(pasted.score, pasted.undo)
  expect(undo.score).toEqual(beforePaste)
  expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(pasted.score)
})

it('blocks an equal total range whose measure split does not match', () => {
  const score = createCrossbarRangeFixture()
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'inner-0', 'b-4')!)
  expect(clipboard).toBeDefined()
  const target = createRangeSelection(score, 'target-a-end', 'target-b-tail')!
  expect(buildRangePasteResult(score, target, clipboard!, () => 'unused')).toEqual({ mismatchedMeasureIndex: 0, mismatchedMeasureIsPartial: true })
})

it('protects a timed hairpin that extends beyond the partial final bar', () => {
  const score = createCrossbarRangeFixture()
  score.hairpins![0].endTime!.tick = 4 * T
  const selection = createRangeSelection(score, 'inner-0', 'b-4')!
  expect(buildFilteredRangeCopyResult(score, selection, {})).toEqual({ blockedBy: 'measure-span-anchor' })
})

it('requires an explicit range and protects events omitted by the selection filter', () => {
  const score = createCrossbarRangeFixture()
  const source = createRangeSelection(score, 'inner-0', 'b-4')!
  const clipboard = buildRangeClipboard(score, source)!
  expect(buildFilteredRangeCopyResult(score, source, { eventTypes: 'notes' }))
    .toEqual({ blockedBy: 'filtered-measure-run' })
  const anchor = createRangeSelection(score, 'target-a-start', 'target-a-start')!
  expect(buildRangePasteResult(score, anchor, clipboard, () => 'unused')).toEqual({ pasteBlockedBy: 'crossbar-selection' })
  const oneBar = createRangeSelection(score, 'target-a-start', 'target-a-end')!
  expect(buildRangePasteResult(score, oneBar, clipboard, () => 'unused')).toEqual({ pasteBlockedBy: 'crossbar-selection' })
  const target = createRangeSelection(score, 'target-a-start', 'target-b-2')!
  expect(buildFilteredRangePasteResult(score, target, clipboard, () => 'unused', { eventTypes: 'notes' }))
    .toEqual({ pasteBlockedBy: 'filtered-measure-range' })
})

it('keeps a nested group intact even when the partial selection crosses the barline', () => {
  const score = createCrossbarRangeFixture()
  score.slurs = []
  score.hairpins = []
  const selection = createRangeSelection(score, 'b-4', 'inner-1')!
  expect(buildFilteredRangeCopyResult(score, selection, {})).toEqual({ blockedBy: 'tuplet-boundary' })
})

it('keeps the sounding accidentals of unselected notes after a cross-bar move', () => {
  const score = createCrossbarRangeFixture()
  const atEnd = (id: string) => createNote({
    id, position: { tick: 3 * T }, pitch: { step: 'F', octave: 4 }
  })
  const [sourceB, targetB] = [bars(score)[1], bars(score)[3]]
  sourceB.voices[0].events.splice(-1, 1, atEnd('source-b-tail'))
  targetB.voices[0].events.splice(-1, 1, atEnd('target-b-tail'))
  const tailPitch = (current: typeof score, index: number) => {
    const bar = bars(current)[index]
    const voice = bar.voices[0]
    const tail = voice.events.at(-1)!
    return tail.type === 'note' ? resolveNotePitch(bar, voice, tail) : undefined
  }
  expect(tailPitch(score, 1)?.alter).toBe(1)
  expect(tailPitch(score, 3)?.alter).toBe(0)
  const source = createRangeSelection(score, 'inner-0', 'b-4')!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, source)!)
  const cut = applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!)
  const target = createRangeSelection(cut.score, 'target-a-start', 'target-b-2')!
  let id = 0
  const pasted = applyScoreCommand(cut.score, buildRangePasteResult(cut.score, target, clipboard, () => `move-${++id}`).command!)
  expect(tailPitch(pasted.score, 1)).toEqual(tailPitch(score, 1))
  expect(tailPitch(pasted.score, 3)).toEqual(tailPitch(score, 3))
  expect(collectTiePairs(pasted.score)).toHaveLength(1)
})

it('blocks a destination slur whose other endpoint is outside the replacement range', () => {
  const score = createCrossbarRangeFixture()
  bars(score)[2].voices[0].events[1] = createNote({
    id: 'target-a-start', position: { tick: T }, pitch: { step: 'C', octave: 4 }
  })
  score.slurs!.push({
    id: 'target-open-slur', startEventId: 'target-a-head', endEventId: 'target-a-start',
    number: 2, engraving: { offsetY: -2 }
  })
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'inner-0', 'b-4')!)!
  const target = createRangeSelection(score, 'target-a-start', 'target-b-2')!
  expect(buildRangePasteResult(score, target, clipboard, () => 'unused')).toEqual({ blockedBySpanAnchor: true })
})
