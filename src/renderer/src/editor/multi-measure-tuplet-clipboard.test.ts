import { expect, it } from 'vitest'
import {
  TICKS_PER_QUARTER as T, applyScoreCommand, collectTiePairs, createDuration, createRest, createTimePosition,
  durationToTicks, measureDurationTicks, validateVoiceTuplets
} from '../../../score-core'
import { createMultiMeasureTupletFixture } from '../../../testing/multi-measure-tuplet-fixture'
import { createPlaybackTimeline } from '../playback/timeline'
import {
  buildCompleteMeasureCutResult, buildFilteredRangeCopyResult, buildFilteredRangePasteResult, buildRangeClipboard,
  captureCutClipboard, createEventSelection, createRangeSelection
} from './editor-state'

const barsOf = (score: ReturnType<typeof createMultiMeasureTupletFixture>) => score.parts[0].staves[0].measures

it.each(['copy', 'cut'] as const)('keeps tuplets, ties and other voices through a complete measure %s', operation => {
  const score = createMultiMeasureTupletFixture()
  const bars = barsOf(score)
  const selection = createRangeSelection(score, 'a-0', 'b-space')!
  const copied = buildRangeClipboard(score, selection)
  expect(copied?.measureDurations).toEqual([3 * T, 4 * T])
  expect(copied?.tuplets).toEqual(bars.slice(0, 2).flatMap(bar => bar.voices[0].tuplets ?? []))
  const clipboard = operation === 'cut' ? captureCutClipboard(score, copied!) : copied!
  const cut = operation === 'cut' ? applyScoreCommand(score, buildCompleteMeasureCutResult(score, selection, clipboard).command!) : undefined
  const beforePaste = cut?.score ?? score
  if (cut) {
    expect(barsOf(beforePaste).slice(0, 2).map(bar => bar.voices[0])).toMatchObject([
      { events: [{ id: 'a-0', type: 'rest', fullMeasure: true }] },
      { events: [{ id: 'tie-to', type: 'rest', fullMeasure: true }] }
    ])
    expect(barsOf(beforePaste).slice(0, 2).every(bar => !bar.voices[0].tuplets?.length)).toBe(true)
    expect(cut.score.slurs).toEqual([])
    expect(cut.score.hairpins).toEqual([])
    expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
  }

  let id = 0
  const target = createEventSelection(beforePaste, 'target-a-full-measure-rest')
  const paste = buildFilteredRangePasteResult(beforePaste, target, clipboard, () => `paste-${++id}`, {})
  expect(paste.command).toBeDefined()
  const moved = applyScoreCommand(beforePaste, paste.command!)
  const after = barsOf(moved.score)
  expect(after.map(measureDurationTicks)).toEqual([3 * T, 4 * T, 3 * T, 4 * T])
  expect(after.map(bar => bar.voices[1])).toEqual(bars.map(bar => bar.voices[1]))
  expect(after.slice(2).map(bar => validateVoiceTuplets(bar.voices[0]))).toEqual([[], []])
  expect(after.slice(2).map(bar => bar.voices[0].events.map(({ type, position, duration }) => ({ type, position, duration }))))
    .toEqual(bars.slice(0, 2).map(bar => bar.voices[0].events.map(({ type, position, duration }) => ({ type, position, duration }))))
  expect(after.slice(2).map(bar => bar.voices[0].tuplets?.[0]?.actualNotes)).toEqual([3, 5])
  expect(after.slice(2).map(bar => bar.voices[0].tuplets?.[0]?.eventIds.length)).toEqual([3, 5])
  const first = after[2].voices[0].events
  const second = after[3].voices[0].events
  expect(collectTiePairs(moved.score)).toContainEqual({ fromEventId: first.at(-1)!.id, toEventId: second[0].id })
  expect(moved.score.hairpins).toContainEqual(expect.objectContaining({
    startEventId: first[2].id, endTime: { measureId: 'target-b', voiceId: 'voice-1', tick: 2 * T }
  }))
  expect(moved.score.slurs).toContainEqual(expect.objectContaining({ startEventId: first[0].id, endEventId: second[5].id }))
  const playback = createPlaybackTimeline(moved.score).events.find(event => event.eventId === first.at(-1)!.id)
  expect(playback?.durationBeats).toBe(2)
  const undone = applyScoreCommand(moved.score, moved.undo)
  expect(undone.score).toEqual(beforePaste)
  expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(moved.score)
})

it('replaces complete target tuplets with ordinary whole-measure rests', () => {
  const score = createMultiMeasureTupletFixture()
  score.slurs = undefined
  score.hairpins = undefined
  for (const bar of barsOf(score).slice(0, 2)) for (const event of bar.voices[0].events) {
    if (event.type === 'note') delete event.ties
  }
  const copied = buildRangeClipboard(score, createRangeSelection(score, 'target-a-full-measure-rest', 'target-b-full-measure-rest')!)!
  let id = 0
  const paste = buildFilteredRangePasteResult(score, createEventSelection(score, 'a-0'), copied, () => `rest-${++id}`, {})
  expect(paste.command).toBeDefined()
  const cleared = applyScoreCommand(score, paste.command!)
  expect(barsOf(cleared.score).slice(0, 2).map(bar => bar.voices[0].tuplets)).toEqual([undefined, undefined])
  expect(barsOf(cleared.score).slice(0, 2).map(bar => bar.voices[0].events)).toMatchObject([
    [{ type: 'rest', fullMeasure: true }], [{ type: 'rest', fullMeasure: true }]
  ])
  expect(applyScoreCommand(cleared.score, cleared.undo).score).toEqual(score)
})

it('repeats a whole-measure paste without duplicating tuplets or spans', () => {
  const score = createMultiMeasureTupletFixture()
  const source = createRangeSelection(score, 'a-0', 'b-space')!
  const clipboard = buildRangeClipboard(score, source)!
  let id = 0
  const nextId = () => `repeat-${++id}`
  const first = buildFilteredRangePasteResult(score, createEventSelection(score, 'target-a-full-measure-rest'), clipboard, nextId, {})
  const applied = applyScoreCommand(score, first.command!)
  const prior = barsOf(applied.score).slice(2)
  const [, lastBar] = prior
  const selection = createRangeSelection(applied.score, prior[0].voices[0].events[0].id, lastBar.voices[0].events.at(-1)!.id)!
  const repeat = buildFilteredRangePasteResult(applied.score, selection, clipboard, nextId, {})
  const result = applyScoreCommand(applied.score, repeat.command!)
  expect(barsOf(result.score).slice(2).map(bar => bar.voices[0].tuplets!.length)).toEqual([1, 1])
  expect(result.score.slurs?.map(span => span.id)).toEqual(applied.score.slurs?.map(span => span.id))
  expect(result.score.hairpins?.map(span => span.id)).toEqual(applied.score.hairpins?.map(span => span.id))
  expect(createPlaybackTimeline(result.score).events.map(({ startBeat, durationBeats, frequency }) =>
    [startBeat, durationBeats, frequency])).toEqual(createPlaybackTimeline(applied.score).events
    .map(({ startBeat, durationBeats, frequency }) => [startBeat, durationBeats, frequency]))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(applied.score)
})

it('requires entire unfiltered measures in the source and destination', () => {
  const score = createMultiMeasureTupletFixture()
  const source = createRangeSelection(score, 'a-0', 'b-space')!
  expect(buildFilteredRangeCopyResult(score, createRangeSelection(score, 'a-2', 'b-space')!, {}).clipboard).toBeUndefined()
  expect(buildFilteredRangeCopyResult(score, source, { eventTypes: 'notes' })).toEqual({ blockedBy: 'filtered-measure-run' })
  const clipboard = buildRangeClipboard(score, source)!
  const target = createEventSelection(score, 'target-a-full-measure-rest')
  expect(buildFilteredRangePasteResult(score, target, clipboard, () => 'unused', { eventTypes: 'rests' }))
    .toEqual({ pasteBlockedBy: 'filtered-measure-start' })
  const bars = barsOf(score)
  bars[2].timeSignature = { beats: 4, beatType: 4 }
  bars[3].timeSignature = { beats: 3, beatType: 4 }
  bars[2].voices[1].events[0].duration = createDuration('whole')
  bars[3].voices[1].events[0].duration = createDuration('half', 1)
  expect(buildFilteredRangePasteResult(score, target, clipboard, () => 'unused', {}))
    .toEqual({ mismatchedMeasureIndex: 0 })
})

it('removes both levels when a complete nested target measure is replaced with rests', () => {
  const score = createMultiMeasureTupletFixture()
  score.slurs = undefined
  score.hairpins = undefined
  for (const bar of barsOf(score).slice(0, 2)) for (const event of bar.voices[0].events) {
    if (event.type === 'note') delete event.ties
  }
  const first = barsOf(score)[0].voices[0]
  const duration = { ...createDuration('16th'), tuplet: { actualNotes: 9, normalNotes: 4 } }
  const inner = Array.from({ length: 3 }, (_, index) => createRest({
    id: `nested-${index}`, position: createTimePosition(T / 3 + index * durationToTicks(duration)), duration
  }))
  const innerIds = inner.map(event => event.id)
  first.events.splice(1, 1, ...inner)
  first.tuplets![0].eventIds.splice(1, 1, ...innerIds)
  first.tuplets!.push({ id: 'nested-triplet', parentId: 'triplet', actualNotes: 3, normalNotes: 2, eventIds: innerIds })
  expect(validateVoiceTuplets(first)).toEqual([])
  const restRange = createRangeSelection(score, 'target-a-full-measure-rest', 'target-b-full-measure-rest')!
  const clipboard = buildRangeClipboard(score, restRange)!
  let id = 0
  const paste = buildFilteredRangePasteResult(score, createEventSelection(score, 'a-0'), clipboard, () => `rest-${++id}`, {})
  const applied = applyScoreCommand(score, paste.command!)
  expect(barsOf(applied.score).slice(0, 2).map(bar => bar.voices[0].tuplets)).toEqual([undefined, undefined])
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
})

it('moves marks on a rest-only slice of a partial measure cut', () => {
  const score = createMultiMeasureTupletFixture()
  score.slurs = undefined
  score.hairpins = undefined
  const bars = score.parts[0].staves[0].measures
  const start = bars[0].voices[0]
  const trailing = start.events.at(-1)!
  start.events[start.events.length - 1] = createRest({
    id: trailing.id, position: trailing.position, duration: trailing.duration, fermata: true
  })
  start.events.find(event => event.id === 'a-space')!.breathMark = 'breath'
  const second = bars[1].voices[0]
  const leading = second.events[0]
  if (leading.type === 'note') delete leading.ties
  const selectedRest = second.events.find(event => event.id === 'b-2')!
  selectedRest.breathMark = 'caesura'
  const original = structuredClone(score)
  const selection = createRangeSelection(score, 'a-space', 'b-4')!
  const clipboard = buildRangeClipboard(score, selection)!
  expect(clipboard.measureDurations).toEqual([2 * T, 3 * T])
  expect(clipboard.events.filter(({ event }) => event.fermata || event.breathMark)
    .map(({ event }) => [event.id, event.fermata, event.breathMark])).toEqual([
      ['a-space', undefined, 'breath'], ['tie-from', true, undefined], ['b-2', undefined, 'caesura']
    ])

  const result = applyScoreCommand(score, buildCompleteMeasureCutResult(score, selection, clipboard).command!)
  const moved = result.score.parts[0].staves[0].measures
  const oldRests = moved[0].voices[0].events.slice(-2)
  expect(oldRests.map(event => [event.id, event.position.tick, event.fermata, event.breathMark])).toEqual([
    ['a-space', T, undefined, undefined], ['tie-from', 2 * T, undefined, undefined]
  ])
  expect(moved[1].voices[0].events.find(event => event.id === 'b-2')?.breathMark).toBeUndefined()
  expect(moved.slice(0, 2).map(bar => validateVoiceTuplets(bar.voices[0]))).toEqual([[], []])
  expect(moved.map(bar => bar.voices[1])).toEqual(bars.map(bar => bar.voices[1]))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(original)
})
