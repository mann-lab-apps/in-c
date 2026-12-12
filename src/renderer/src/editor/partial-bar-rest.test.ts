import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../../project/schema'
import {
  TICKS_PER_QUARTER as T, applyScoreCommand, collectOctaveShiftOffsets, createRest, validateMeasureRhythm, voiceEventDurationTicks
} from '../../../score-core'
import { createPartialBarRestFixture } from '../../../testing/partial-bar-rest-fixture'
import {
  buildCompleteMeasureCutResult, buildFilteredRangePasteResult, buildRangeClipboard, buildRangePasteResult,
  captureCutClipboard, createRangeSelection
} from './editor-state'

type Fixture = ReturnType<typeof createPartialBarRestFixture>
const bars = (score: Fixture) => score.parts[0].staves[0].measures

it.each([
  { beats: 3, wholeSource: false, cut: false },
  { beats: 5, wholeSource: false, cut: true },
  { beats: 5, wholeSource: true, cut: false }
])('pastes a $beats-beat full-measure rest into part of a longer bar (wholeSource=$wholeSource, cut=$cut)', ({ beats, wholeSource, cut }) => {
  const score = createPartialBarRestFixture(beats, wholeSource)
  const source = createRangeSelection(score, 'source-start', 'source-rest')!
  const copied = buildRangeClipboard(score, source)!
  expect(copied.measureDurations).toEqual([T, beats * T])
  const clipboard = cut ? captureCutClipboard(score, copied) : copied
  const cleared = cut ? applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!) : undefined
  const before = cleared?.score ?? score
  const target = createRangeSelection(before, 'target-start', 'target-b-' + (beats - 1))!
  let id = 0
  const paste = buildRangePasteResult(before, target, clipboard, () => 'pasted-' + ++id)
  expect(paste.command).toBeDefined()
  expect(paste.pastedEventCount).toBe(beats === 3 ? 2 : 3)
  const moved = applyScoreCommand(before, paste.command!)
  const [sourceA, sourceB, targetA, targetB] = bars(moved.score)
  const rests = targetB.voices[0].events.slice(0, -1)
  expect(rests.map(rest => [rest.type, rest.position.tick, voiceEventDurationTicks(rest, targetB)]))
    .toEqual(beats === 3 ? [['rest', 0, 3 * T]] : [['rest', 0, 4 * T], ['rest', 4 * T, T]])
  expect(rests.every(rest => rest.type === 'rest' && !rest.fullMeasure)).toBe(true)
  const newIds = [targetA.voices[0].events[1].id, ...rests.map(rest => rest.id)]
  expect(paste.pastedSelection).toMatchObject({
    type: 'range', eventIds: newIds, anchorEventId: newIds[0], focusEventId: newIds.at(-1)
  })
  expect(buildRangeClipboard(moved.score, paste.pastedSelection!)?.events.map(({ event }) => event.id)).toEqual(newIds)
  expect(targetB.voices[0].events.at(-1)).toEqual(bars(score)[3].voices[0].events.at(-1))
  expect(targetB.voices[1]).toEqual(bars(score)[3].voices[1])
  expect(targetA.voices[0].events[0]).toEqual(bars(score)[2].voices[0].events[0])
  expect(sourceA).toEqual(bars(before)[0])
  expect(sourceB.voices[0].events[0]).toMatchObject({ id: 'source-rest', fullMeasure: true })
  expect(bars(moved.score).every(bar => validateMeasureRhythm(bar).isExact)).toBe(true)
  const span = moved.score.hairpins!.find(item => item.startEventId === targetA.voices[0].events[1].id)
  expect(span).toMatchObject(beats === 3
    ? { endEventId: rests[0].id, endAnchor: 'release', engraving: { height: 2 } }
    : { endTime: { measureId: targetB.id, voiceId: 'voice-1', tick: 5 * T }, engraving: { height: 2 } })
  const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(moved.score)))
  expect(reopened.score.hairpins).toEqual(moved.score.hairpins)
  const undone = applyScoreCommand(moved.score, moved.undo)
  expect(undone.score).toEqual(before)
  expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(moved.score)
  if (cleared) expect(applyScoreCommand(before, cleared.undo).score).toEqual(score)
})

it('protects a fermata that would have a different playback duration on a shorter rest', () => {
  const score = createPartialBarRestFixture()
  bars(score)[1].voices[0].events[0].fermata = true
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'source-start', 'source-rest')!)!
  const target = createRangeSelection(score, 'target-start', 'target-b-4')!
  expect(buildRangePasteResult(score, target, clipboard, () => 'unused')).toEqual({ pasteBlockedBy: 'partial-rest-duration' })
})

it('protects events omitted by the filter even when the shortened range has the right length', () => {
  const score = createPartialBarRestFixture(5, true)
  const voice = bars(score)[3].voices[0]
  const outside = voice.events[5]
  voice.events[5] = createRest({ id: outside.id, position: outside.position, duration: outside.duration })
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'source-start', 'source-rest')!)!
  const target = createRangeSelection(score, 'target-start', 'target-b-5')!
  expect(buildFilteredRangePasteResult(score, target, clipboard, () => 'unused', { eventTypes: 'notes' }))
    .toEqual({ pasteBlockedBy: 'filtered-measure-range' })
})

it('reconnects an existing release hairpin to the final split rest and reuses the copied span on a repeat paste', () => {
  const score = createPartialBarRestFixture()
  bars(score)[3].voices[0].events[4] = createRest({ id: 'end-rest', position: { tick: 4 * T } })
  score.hairpins!.push({
    id: 'destination-release', type: 'diminuendo', startEventId: 'target-start',
    endEventId: 'end-rest', endAnchor: 'release', engraving: { offsetY: -2 }
  })
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'source-start', 'source-rest')!)!
  let id = 0
  const nextId = () => 'repeat-' + ++id
  const target = createRangeSelection(score, 'target-start', 'end-rest')!
  const paste = buildRangePasteResult(score, target, clipboard, nextId)
  expect(paste.reconnectedHairpinCount).toBe(1)
  expect(paste.addedHairpinCount).toBe(1)
  const moved = applyScoreCommand(score, paste.command!).score
  const start = bars(moved)[2].voices[0].events[1]
  const end = bars(moved)[3].voices[0].events[1]
  expect(moved.hairpins).toContainEqual({
    ...score.hairpins![1], startEventId: start.id, endEventId: end.id
  })
  const repeat = buildRangePasteResult(moved, createRangeSelection(moved, start.id, end.id)!, clipboard, nextId)
  expect(repeat.reconnectedHairpinCount).toBe(2)
  expect(repeat.reusedHairpinCount).toBe(1)
  const repeated = applyScoreCommand(moved, repeat.command!)
  expect(repeated.score.hairpins).toHaveLength(3)
  expect(applyScoreCommand(repeated.score, repeated.undo).score).toEqual(moved)
})

it('preserves the octave of a cut note in the measure after a split rest', () => {
  const score = createPartialBarRestFixture()
  const [phrase, silence, targetPhrase, targetSilence] = bars(score)
  const [head, note] = phrase.voices[0].events
  phrase.voices[0].events = [{ ...note, position: { tick: 0 } }, { ...head, position: { tick: T } }]
  const [outside, targetNote] = targetPhrase.voices[0].events
  targetPhrase.voices[0].events = [{ ...targetNote, position: { tick: 0 } }, { ...outside, position: { tick: T } }]
  bars(score).splice(0, 4, silence, phrase, targetSilence, targetPhrase)
  bars(score).forEach((bar, index) => { bar.number = index + 1 })
  score.hairpins = []
  score.octaveShifts = [{ id: 'phrase-octave', type: '8va', startEventId: note.id, endEventId: note.id }]

  const source = createRangeSelection(score, 'source-rest', note.id)!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, source)!)
  const cleared = applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!).score
  const target = createRangeSelection(cleared, 'target-b-1', targetNote.id)!
  let id = 0
  const paste = buildRangePasteResult(cleared, target, clipboard, () => 'octave-' + ++id)
  expect(paste.command).toBeDefined()
  const moved = applyScoreCommand(cleared, paste.command!).score
  const offsets = collectOctaveShiftOffsets(moved)
  const movedNote = bars(moved)[3].voices[0].events[0]
  expect(offsets.get(movedNote.id)).toBe(collectOctaveShiftOffsets(score).get(note.id))
  expect(offsets.get(outside.id) ?? 0).toBe(0)
  expect(bars(moved)[2].voices[0].events.map(event => [event.type, event.position.tick]))
    .toEqual([['note', 0], ['rest', T], ['rest', 5 * T]])
  expect(bars(moved)[3].voices[0].events[1]).toEqual(targetPhrase.voices[0].events[1])
})
