import { expect, it } from 'vitest'
import {
  TICKS_PER_QUARTER as T, applyScoreCommand, collectTiePairs, createDuration, createNote, createRest, createTimePosition, durationToTicks, validateVoiceTuplets
} from '../../../score-core'
import { createMultiMeasureTupletFixture } from '../../../testing/multi-measure-tuplet-fixture'
import { createPlaybackTimeline } from '../playback/timeline'
import {
  buildCompleteMeasureCutResult, buildCutWithContainedNotation, buildFilteredDeleteResult, buildFilteredRangeCopyResult,
  buildRangeClipboard, buildRangePasteResult, captureCutClipboard, createEventSelection, createRangeSelection
} from './editor-state'

const bars = (score: ReturnType<typeof createMultiMeasureTupletFixture>) => score.parts[0].staves[0].measures

function createTremoloCutFixture() {
  const score = createMultiMeasureTupletFixture()
  const [source, , destination] = bars(score)
  const voice = source.voices[0]
  const duration = createDuration('eighth')
  const start = createNote({
    id: 'tremolo-start', position: createTimePosition(T), duration,
    pitch: { step: 'E', octave: 5 }, breathMark: 'caesura'
  })
  const end = createNote({
    id: 'tremolo-end', position: createTimePosition(T + T / 2), duration,
    pitch: { step: 'G', octave: 5 }, breathMark: 'breath'
  })
  voice.events.splice(3, 1, start, end)
  voice.tremoloPairs = [{ startEventId: start.id, endEventId: end.id, marks: 2 }]
  destination.voices[0].events = [
    createRest({ id: 'target-space' }),
    createRest({ id: 'target-tail', position: createTimePosition(T), duration: createDuration('half') })
  ]
  return { score, source, destination, start, end, voice }
}

it('cuts a complete alternating tremolo beside an unrelated tuplet', () => {
  const { score, source, destination, start, end, voice } = createTremoloCutFixture()
  const original = structuredClone(score)
  const selection = createRangeSelection(score, start.id, end.id)!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, selection)!)
  expect(clipboard.tremoloPairs).toEqual(voice.tremoloPairs)
  expect(buildFilteredDeleteResult(score, selection, {})).toEqual({ blockedByLinkedNote: true })

  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, selection, clipboard, {})!.command!)
  const [afterCut] = bars(cut.score)
  const edited = afterCut.voices[0]
  expect(edited.events.slice(3, 5)).toEqual([start, end].map(({ id, position, duration }) => ({
    type: 'rest', id, position, duration
  })))
  expect(edited.tremoloPairs).toBeUndefined()
  expect(edited.tuplets).toEqual(voice.tuplets)
  expect(edited.events.slice(0, 3)).toEqual(voice.events.slice(0, 3))
  expect(afterCut.voices[1]).toEqual(source.voices[1])
  expect(collectTiePairs(cut.score)).toEqual(collectTiePairs(original))
  expect(cut.score.slurs).toEqual(original.slurs)
  expect(cut.score.hairpins).toEqual(original.hairpins)

  let id = 0
  const paste = buildRangePasteResult(cut.score, createEventSelection(cut.score, 'target-space'),
    clipboard, () => `moved-${++id}`)
  const moved = applyScoreCommand(cut.score, paste.command!)
  const target = bars(moved.score)[2]
  const [first, second] = target.voices[0].events
  expect([first, second]).toMatchObject([
    { id: 'moved-1', position: createTimePosition(0), duration: start.duration, pitch: start.pitch, breathMark: start.breathMark },
    { id: 'moved-2', position: createTimePosition(T / 2), duration: end.duration, pitch: end.pitch, breathMark: end.breathMark }
  ])
  expect(target.voices[0].tremoloPairs).toEqual([{ startEventId: first.id, endEventId: second.id, marks: 2 }])
  expect(target.voices[1]).toEqual(destination.voices[1])
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(original)
})

it.each(['start', 'end'] as const)('blocks cutting only the %s of an alternating tremolo', endpoint => {
  const { score, start, end } = createTremoloCutFixture()
  const event = endpoint === 'start' ? start : end
  const selection = createEventSelection(score, event.id)
  const clipboard = buildRangeClipboard(score, selection)!
  expect(clipboard.tremoloPairs).toBeUndefined()
  expect(buildCutWithContainedNotation(score, selection, clipboard, {})).toEqual({ cutBlockedByOpenTremolo: true })
})

it.each([{ nested: false, members: 3 }, { nested: true, members: 5 }])(
  'moves attached marks once when cutting a complete tuplet (nested: $nested)',
  ({ nested, members }) => {
    const score = createMultiMeasureTupletFixture({ nested })
    score.slurs = undefined
    score.hairpins = undefined
    const [source] = bars(score)
    const voice = source.voices[0]
    const selected = voice.events.slice(0, members)
    selected[0].fermata = true
    selected[0].breathMark = 'breath'
    selected[1].breathMark = 'caesura'
    selected.at(-1)!.fermata = true
    voice.events.at(-1)!.breathMark = 'caesura'
    source.voices[1].events[0].fermata = true
    const original = structuredClone(score)

    const selection = createRangeSelection(score, selected[0].id, selected.at(-1)!.id)!
    const clipboard = captureCutClipboard(score, buildRangeClipboard(score, selection)!)
    const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, selection, clipboard, {})!.command!)
    const [afterCut] = bars(cut.score)
    const rests = afterCut.voices[0].events.slice(0, members)

    expect(rests.map(({ type, id, position, duration, fermata, breathMark }) => ({
      type, id, position, duration, fermata, breathMark
    }))).toEqual(selected.map(({ id, position, duration }) => ({
      type: 'rest', id, position, duration, fermata: undefined, breathMark: undefined
    })))
    expect(afterCut.voices[0].tuplets).toEqual(voice.tuplets)
    expect(afterCut.voices[0].events.slice(members)).toEqual(voice.events.slice(members))
    expect(afterCut.voices[1]).toEqual(source.voices[1])

    let id = 0
    const command = buildRangePasteResult(cut.score, createEventSelection(cut.score, 'a-space'),
      clipboard, () => `qa-moved-${++id}`).command!
    const moved = applyScoreCommand(cut.score, command)
    const pasted = bars(moved.score)[0].voices[0]
    const copies = pasted.events.slice(members, 2 * members)
    expect(copies.map(({ type, fermata, breathMark, duration }) => ({ type, fermata, breathMark, duration })))
      .toEqual(selected.map(({ type, fermata, breathMark, duration }) => ({ type, fermata, breathMark, duration })))
    expect(validateVoiceTuplets(pasted)).toEqual([])
    expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
    expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(original)
  }
)

it('cuts marked ordinary rests beside a tuplet while ordinary delete still protects the range', () => {
  const score = createMultiMeasureTupletFixture()
  score.slurs = undefined
  const [source, following] = bars(score)
  const voice = source.voices[0]
  const afterTuplet = voice.events.find(event => event.id === 'a-space')!
  afterTuplet.fermata = true
  afterTuplet.breathMark = 'breath'
  const tail = voice.events.at(-1)!
  voice.events.splice(-1, 1, createRest({
    id: tail.id, position: tail.position, duration: tail.duration, breathMark: 'caesura'
  }))
  const opening = following.voices[0].events[0]
  if (opening.type === 'note') delete opening.ties
  score.hairpins = [{ id: 'outside-range', type: 'crescendo',
    startEventId: voice.events[0].id, endEventId: voice.events[2].id }]
  const original = structuredClone(score)
  const selection = createRangeSelection(score, afterTuplet.id, tail.id)!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, selection)!)
  expect(buildFilteredDeleteResult(score, selection, {})).toEqual({ blockedByLinkedNote: true })
  expect(clipboard.events.map(({ event }) => [event.id, event.fermata, event.breathMark])).toEqual([
    [afterTuplet.id, true, 'breath'], [tail.id, undefined, 'caesura']
  ])

  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, selection, clipboard, {})!.command!)
  const edited = bars(cut.score)[0].voices[0]
  expect(edited.events.slice(0, 3)).toEqual(voice.events.slice(0, 3))
  expect(edited.tuplets).toEqual(voice.tuplets)
  expect(edited.events.slice(3)).toEqual(voice.events.slice(3).map(event => ({
    ...event, fermata: undefined, breathMark: undefined
  })))
  expect(bars(cut.score)[0].voices[1]).toEqual(source.voices[1])
  expect(cut.score.hairpins).toEqual(score.hairpins)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(original)
})

it('moves a marked ordinary note and rest beside an unrelated tuplet', () => {
  const score = createMultiMeasureTupletFixture()
  score.slurs = undefined
  score.hairpins = undefined
  const [source, next] = bars(score)
  const voice = source.voices[0]
  const selected = voice.events.slice(3)
  const [rest, note] = selected
  rest.fermata = true
  rest.breathMark = 'breath'
  note.breathMark = 'caesura'
  if (note.type === 'note') delete note.ties
  const following = next.voices[0].events[0]
  if (following.type === 'note') delete following.ties
  const original = structuredClone(score)
  const selection = createRangeSelection(score, rest.id, note.id)!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, selection)!)
  expect(buildFilteredDeleteResult(score, selection, {})).toEqual({ blockedByLinkedNote: true })
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, selection, clipboard, {})!.command!)
  const after = bars(cut.score)[0].voices[0]
  expect(after.tuplets).toEqual(voice.tuplets)
  expect(after.events.slice(0, 3)).toEqual(voice.events.slice(0, 3))
  expect(after.events.slice(3)).toMatchObject(selected.map(({ id, position, duration }) => ({ type: 'rest', id, position, duration })))
  expect(after.events.slice(3).every(event => !event.fermata && !event.breathMark)).toBe(true)
  expect(bars(cut.score)[0].voices[1]).toEqual(source.voices[1])
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(original)
})

it('cuts a complete tie beside an unrelated tuplet', () => {
  const score = createMultiMeasureTupletFixture()
  score.slurs = undefined
  score.hairpins = undefined
  const [source, next, target] = bars(score)
  const voice = source.voices[0]
  const first = voice.events[3]
  const second = voice.events[4]
  if (second.type !== 'note') throw new Error('Expected the original tied note')
  voice.events[3] = createNote({ id: first.id, position: first.position, duration: first.duration,
    pitch: second.pitch, ties: { start: true }, breathMark: 'caesura' })
  second.ties = { stop: true }
  second.fermata = true
  const formerTie = next.voices[0].events[0]
  if (formerTie.type === 'note') delete formerTie.ties
  target.voices[0].events = Array.from({ length: 3 }, (_, index) =>
    createRest({ id: `target-tie-rest-${index}`, position: createTimePosition(index * T) }))
  const original = structuredClone(score)

  const single = createEventSelection(score, first.id)!
  expect(buildFilteredRangeCopyResult(score, single, {})).toEqual({ blockedBy: 'tie-boundary' })
  const selection = createRangeSelection(score, first.id, second.id)!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, selection)!)
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, selection, clipboard, {})!.command!)
  const edited = bars(cut.score)[0].voices[0]
  expect(edited.tuplets).toEqual(voice.tuplets)
  expect(edited.events.slice(0, 3)).toEqual(voice.events.slice(0, 3))
  expect(edited.events.slice(3)).toMatchObject([
    { id: first.id, type: 'rest', position: first.position, duration: first.duration },
    { id: second.id, type: 'rest', position: second.position, duration: second.duration }
  ])
  expect(edited.events.slice(3).every(event => !event.fermata && !event.breathMark)).toBe(true)
  expect(collectTiePairs(cut.score)).toEqual([])

  const destination = createRangeSelection(cut.score, 'target-tie-rest-0', 'target-tie-rest-1')!
  let id = 0
  const moved = applyScoreCommand(cut.score, buildRangePasteResult(cut.score, destination, clipboard, () => `moved-${++id}`).command!)
  const [start, end] = bars(moved.score)[2].voices[0].events
  expect(start).toMatchObject({ type: 'note', ties: { start: true }, breathMark: 'caesura' })
  expect(end).toMatchObject({ type: 'note', ties: { stop: true }, fermata: true })
  expect(collectTiePairs(moved.score)).toEqual([{ fromEventId: start.id, toEventId: end.id }])
  const played = createPlaybackTimeline(moved.score).events.find(event => event.eventId === start.id)!
  expect(played.durationBeats).toBe(2.5)
  expect(bars(moved.score).map(bar => bar.voices[1])).toEqual(bars(score).map(bar => bar.voices[1]))
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(original)
})

it('moves a complete nested group within a measure and puts its original subdivision in rests', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  score.slurs = undefined
  score.hairpins = undefined
  const original = bars(score)[0].voices[0]
  expect(validateVoiceTuplets(original)).toEqual([])
  const selection = createRangeSelection(score, 'inner-0', 'a-2')!
  const copied = buildRangeClipboard(score, selection)
  expect(copied?.tuplets).toEqual(original.tuplets)
  const clipboard = captureCutClipboard(score, copied!)
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, selection, clipboard, {})!.command!)
  const rested = bars(cut.score)[0].voices[0]
  expect(rested.tuplets).toEqual(original.tuplets)
  expect(rested.events.slice(0, 5).map(({ type, position, duration }) => ({ type, position, duration })))
    .toEqual(original.events.slice(0, 5).map(({ position, duration }) => ({ type: 'rest', position, duration })))
  let id = 0
  const paste = buildRangePasteResult(cut.score, createEventSelection(cut.score, 'a-space'), clipboard, () => `paste-${++id}`)
  expect(paste.command).toBeDefined()
  const moved = applyScoreCommand(cut.score, paste.command!)
  const destination = bars(moved.score)[0].voices[0]
  expect(destination.tuplets?.slice(2)).toEqual([
    { id: 'paste-6', actualNotes: 3, normalNotes: 2, eventIds: ['paste-1', 'paste-2', 'paste-3', 'paste-4', 'paste-5'] },
    { id: 'paste-7', parentId: 'paste-6', actualNotes: 3, normalNotes: 2, eventIds: ['paste-1', 'paste-2', 'paste-3'] }
  ])
  const attacks = (value: typeof score, ids: string[]) => createPlaybackTimeline(value).events
    .filter(event => ids.includes(event.eventId) && event.frequency)
    .map(({ startBeat, durationBeats, frequency }) => ({
      tick: Math.round(startBeat * T), duration: Math.round(durationBeats * T), frequency
    }))
  expect(attacks(moved.score, destination.tuplets![2].eventIds)).toEqual(
    attacks(score, original.tuplets![0].eventIds).map(event => ({ ...event, tick: event.tick + T })))
  const replacing = buildRangePasteResult(moved.score, selection, clipboard, () => `replace-${++id}`)
  const replaced = applyScoreCommand(moved.score, replacing.command!)
  const [newOuter, newInner, ...neighbor] = bars(replaced.score)[0].voices[0].tuplets!
  expect(newOuter.id).not.toBe(original.tuplets![0].id)
  expect(newInner.parentId).toBe(newOuter.id)
  expect(neighbor).toEqual(destination.tuplets!.slice(2))
  expect(applyScoreCommand(replaced.score, replaced.undo).score).toEqual(moved.score)
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
})

it('moves same-start outer and inner tuplets through a mixed-meter complete measure cut', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const selection = createRangeSelection(score, 'inner-0', 'b-space')!
  const copied = buildRangeClipboard(score, selection)
  expect(copied?.tuplets?.map(group => group.id)).toEqual(['triplet', 'inner-triplet', 'quintuplet'])
  const clipboard = captureCutClipboard(score, copied!)
  const cut = applyScoreCommand(score, buildCompleteMeasureCutResult(score, selection, clipboard).command!)
  expect(bars(cut.score).slice(0, 2).map(bar => bar.voices[0].tuplets)).toEqual([undefined, undefined])
  let id = 0
  const target = createEventSelection(cut.score, 'target-a-full-measure-rest')
  const paste = buildRangePasteResult(cut.score, target, clipboard, () => `move-${++id}`)
  expect(paste.command).toBeDefined()
  const moved = applyScoreCommand(cut.score, paste.command!)
  const after = bars(moved.score)
  const [outer, inner] = after[2].voices[0].tuplets!
  expect(inner.parentId).toBe(outer.id)
  expect(inner.eventIds).toEqual(outer.eventIds.slice(0, 3))
  expect(after[3].voices[0].tuplets?.map(group => group.actualNotes)).toEqual([5])
  expect(after.map(bar => validateVoiceTuplets(bar.voices[0]))).toEqual([[], [], [], []])
  expect(after.map(bar => bar.voices[1])).toEqual(bars(score).map(bar => bar.voices[1]))
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
})

it('protects the outer group when only the entire inner group is selected', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const inner = createRangeSelection(score, 'inner-0', 'inner-2')!
  expect(buildFilteredRangeCopyResult(score, inner, {})).toEqual({ blockedBy: 'tuplet-boundary' })
  const clipboard = buildRangeClipboard(score, createEventSelection(score, 'a-space'))!
  expect(buildRangePasteResult(score, inner, clipboard, () => 'unused')).toEqual({ pasteBlockedBy: 'tuplet-boundary' })
})

it('remaps two inner groups even when their parent was stored after its children', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  score.slurs = undefined
  score.hairpins = undefined
  const source = bars(score)[0].voices[0]
  const [outer, left] = source.tuplets!
  const duration = { ...createDuration('16th'), tuplet: { actualNotes: 9, normalNotes: 4 } }
  const rightEvents = Array.from({ length: 3 }, (_, index) => createRest({
    id: `right-${index}`, position: createTimePosition(2 * T / 3 + index * durationToTicks(duration)), duration
  }))
  const eventIds = rightEvents.map(event => event.id)
  source.events.splice(4, 1, ...rightEvents)
  outer.eventIds.splice(4, 1, ...eventIds)
  source.tuplets = [left, { ...left, id: 'right', eventIds }, outer]
  expect(validateVoiceTuplets(source)).toEqual([])
  const selection = createRangeSelection(score, 'inner-0', 'right-2')!
  const clipboard = buildRangeClipboard(score, selection)!
  let id = 0
  const paste = buildRangePasteResult(score, createEventSelection(score, 'a-space'), clipboard, () => `copy-${++id}`)
  const applied = applyScoreCommand(score, paste.command!)
  const voice = bars(applied.score)[0].voices[0]
  const [newOuter, newLeft, newRight] = voice.tuplets!.slice(3)
  expect([newLeft.parentId, newRight.parentId]).toEqual([newOuter.id, newOuter.id])
  expect(newLeft.eventIds).toEqual(newOuter.eventIds.slice(0, 3))
  expect(newRight.eventIds).toEqual(newOuter.eventIds.slice(4))
  expect(validateVoiceTuplets(voice)).toEqual([])
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
})

function ordinarySlur() {
  const score = createMultiMeasureTupletFixture()
  score.hairpins = undefined
  const bars = score.parts[0].staves[0].measures
  const first = bars[0]
  first.timeSignature = { beats: 4, beatType: 4 }
  first.voices[1].events[0].duration = createDuration('whole')
  const voice = first.voices[0]
  const startingNote = voice.events.at(-1)!
  if (startingNote.type === 'note') delete startingNote.ties
  const following = bars[1].voices[0].events[0]
  if (following.type === 'note') delete following.ties
  voice.events[3].fermata = true
  voice.events.push(createNote({ id: 'slur-tail', pitch: { step: 'G', octave: 4 }, position: createTimePosition(3 * T) }))
  score.slurs = [{ id: 'contained', startEventId: startingNote.id, endEventId: 'slur-tail' }]
  return { score, first, voice }
}

it('moves a fully selected ordinary slur alongside unrelated tuplets', () => {
  const { score, first, voice } = ordinarySlur()
  const selection = createRangeSelection(score, 'a-space', 'slur-tail')!
  const clipboard = buildRangeClipboard(score, selection)!
  expect(clipboard.slurs).toEqual(score.slurs)
  const result = buildCutWithContainedNotation(score, selection, clipboard, {})!
  expect(result.command).toBeDefined()
  const cut = applyScoreCommand(score, result.command!)
  const measure = cut.score.parts[0].staves[0].measures[0]
  expect(measure.voices[0].tuplets).toEqual(voice.tuplets)
  expect(measure.voices[0].events.slice(0, 3)).toEqual(voice.events.slice(0, 3))
  expect(measure.voices[1]).toEqual(first.voices[1])
  expect(cut.score.slurs).toEqual([])
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
})

it('keeps a slur endpoint that lies outside an ordinary mixed cut range', () => {
  const { score } = ordinarySlur()
  const selection = createRangeSelection(score, 'a-space', 'tie-from')!
  const clipboard = buildRangeClipboard(score, selection)!
  expect(clipboard.slurs).toBeUndefined()
  const before = structuredClone(score)
  expect(buildCutWithContainedNotation(score, selection, clipboard, {})).toEqual({ cutBlockedByOpenSpan: true })
  expect(score).toEqual(before)
})
