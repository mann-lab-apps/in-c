import { expect, it } from 'vitest'
import {
  TICKS_PER_QUARTER as T, applyScoreCommand, createDuration, createMeasure, createNote, createPart,
  createRest, createScore, createStaff, createTimePosition, createVoice, durationToTicks,
  resolveTremoloPairs, validateVoiceTuplets, type TremoloPair
} from '../../../score-core'
import { createPlaybackTimeline } from '../playback/timeline'
import {
  buildCutWithContainedNotation, buildFilteredRangeCopyResult, buildRangeClipboard,
  buildRangePasteResult, captureCutClipboard, createRangeSelection
} from './editor-state'

const ratio = { actualNotes: 3, normalNotes: 2 }
const tripletDuration = { ...createDuration('eighth'), tuplet: ratio }
const slot = durationToTicks(tripletDuration)
const voiceOf = (score: ReturnType<typeof createScore>) => score.parts[0].staves[0].measures[0].voices[0]

function fixture() {
  const first = (prefix: string, tick: number) => createNote({
    id: `${prefix}-first`, position: createTimePosition(tick), duration: tripletDuration, pitch: { step: 'C', octave: 4 }
  })
  const last = (prefix: string, tick: number) => createNote({
    id: `${prefix}-last`, position: createTimePosition(tick), duration: tripletDuration, pitch: { step: 'D', octave: 4 }
  })
  const group = (prefix: string, tick: number) => [
    first(prefix, tick),
    createRest({ id: `${prefix}-rest`, position: createTimePosition(tick + slot), duration: tripletDuration }),
    last(prefix, tick + 2 * slot)
  ]
  const source = group('source', 0)
  const neighbor = group('neighbor', 3 * T)
  return createScore({ parts: [createPart({ staves: [createStaff({ measures: [
    createMeasure({ voices: [createVoice({
      events: [...source, createRest({ id: 'target', position: createTimePosition(T) }),
        createNote({ id: 'outside', position: createTimePosition(2 * T), pitch: { step: 'E', octave: 4 } }), ...neighbor],
      tuplets: [
        { id: 'source-group', ...ratio, eventIds: source.map(event => event.id) },
        { id: 'neighbor-group', ...ratio, eventIds: neighbor.map(event => event.id) }
      ]
    })] })
  ] })] })] })
}

it('copies a whole triplet including its rest into a regular beat and keeps neighboring tuplets', () => {
  const score = fixture()
  const source = createRangeSelection(score, 'source-first', 'source-last')!
  const clipboard = buildRangeClipboard(score, source)
  expect(clipboard?.tuplets).toEqual([voiceOf(score).tuplets![0]])
  let id = 0
  const target = { type: 'event', eventId: 'target' } as const
  const paste = buildRangePasteResult(score, target, clipboard!, () => `copy-${++id}`)
  expect(paste.command).toBeDefined()
  const applied = applyScoreCommand(score, paste.command!)
  const next = voiceOf(applied.score)
  expect(next.events.slice(3, 6).map(event => [event.type, event.position.tick])).toEqual([
    ['note', T], ['rest', T + slot], ['note', T + 2 * slot]
  ])
  const [sourceGroup, neighborGroup] = voiceOf(score).tuplets!
  expect(next.tuplets).toEqual([sourceGroup, {
    id: 'copy-4', ...ratio, eventIds: ['copy-1', 'copy-2', 'copy-3']
  }, neighborGroup])
  expect(validateVoiceTuplets(next)).toEqual([])
  expect(next.events.slice(6)).toEqual(voiceOf(score).events.slice(4))
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
})

it('cuts a whole triplet into rests at its original subdivision, then moves it in a separate edit', () => {
  const score = fixture()
  const source = createRangeSelection(score, 'source-first', 'source-last')!
  const copied = buildRangeClipboard(score, source)
  expect(copied).toBeDefined()
  const clipboard = captureCutClipboard(score, copied!)
  const cut = buildCutWithContainedNotation(score, source, clipboard, {})!
  expect(cut.command).toBeDefined()
  const cleared = applyScoreCommand(score, cut.command!)
  const before = voiceOf(score)
  const rested = voiceOf(cleared.score)
  expect(rested.events.slice(0, 3).map(event => [event.type, event.id, event.position, event.duration]))
    .toEqual(before.events.slice(0, 3).map(event => ['rest', event.id, event.position, event.duration]))
  expect(rested.tuplets).toEqual(before.tuplets)
  let id = 0
  const move = buildRangePasteResult(cleared.score, { type: 'event', eventId: 'target' }, clipboard, () => `move-${++id}`)
  const result = applyScoreCommand(cleared.score, move.command!)
  const sounds = (value: typeof score, prefix: string) => createPlaybackTimeline(value).events
    .filter(event => event.eventId.startsWith(prefix) && event.frequency)
    .map(({ startBeat, durationBeats, frequency }) => ({ tick: Math.round(startBeat * T), ticks: Math.round(durationBeats * T), frequency }))
  expect(sounds(result.score, 'move-')).toEqual(sounds(score, 'source-').map(event => ({ ...event, tick: event.tick + T })))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(cleared.score)
  expect(applyScoreCommand(cleared.score, cleared.undo).score).toEqual(score)
})

it('rejects a selection that takes only part of a tuplet', () => {
  const score = fixture()
  const selection = createRangeSelection(score, 'source-first', 'source-rest')!
  expect(buildFilteredRangeCopyResult(score, selection, {})).toEqual({ blockedBy: 'tuplet-boundary' })
  const source = createRangeSelection(score, 'source-first', 'source-last')!
  expect(buildFilteredRangeCopyResult(score, source, { eventTypes: 'notes' })).toEqual({ blockedBy: 'tuplet-boundary' })
  const clipboard = buildRangeClipboard(score, source)!
  const target = createRangeSelection(score, 'neighbor-first', 'neighbor-rest')!
  expect(buildRangePasteResult(score, target, clipboard, () => 'unused')).toEqual({ pasteBlockedBy: 'tuplet-boundary' })
})

it.each(['ordinary beat', 'whole tuplet'] as const)('replaces a complete target group with a %s in one transaction', replacement => {
  const score = fixture()
  const source = replacement === 'ordinary beat' ? { type: 'event', eventId: 'outside' } as const
    : createRangeSelection(score, 'source-first', 'source-last')!
  const clipboard = buildRangeClipboard(score, source)!
  const destination = createRangeSelection(score, 'neighbor-first', 'neighbor-last')!
  let id = 0
  const paste = buildRangePasteResult(score, destination, clipboard, () => `replacement-${++id}`)
  const applied = applyScoreCommand(score, paste.command!)
  const groups = voiceOf(applied.score).tuplets!
  expect(groups[0]).toEqual(voiceOf(score).tuplets![0])
  expect(groups.map(group => group.id)).toEqual(replacement === 'ordinary beat'
    ? ['source-group'] : ['source-group', 'replacement-4'])
  expect(validateVoiceTuplets(voiceOf(applied.score))).toEqual([])
  const undone = applyScoreCommand(applied.score, applied.undo)
  expect(undone.score).toEqual(score)
  expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(applied.score)
})

it('protects partial nested selections while allowing another flat group in that voice', () => {
  const score = fixture()
  const voice = voiceOf(score)
  const innerDuration = { ...createDuration('16th'), tuplet: { actualNotes: 9, normalNotes: 4 } }
  const inner = Array.from({ length: 3 }, (_, index) => createRest({
    id: `inner-${index}`, position: createTimePosition(slot + index * durationToTicks(innerDuration)), duration: innerDuration
  }))
  const innerIds = inner.map(event => event.id)
  voice.events.splice(1, 1, ...inner)
  voice.tuplets![0].eventIds.splice(1, 1, ...innerIds)
  voice.tuplets!.push({ id: 'inner', parentId: 'source-group', ...ratio, eventIds: innerIds })
  expect(validateVoiceTuplets(voice)).toEqual([])
  const nested = createRangeSelection(score, 'inner-0', 'inner-2')!
  expect(buildFilteredRangeCopyResult(score, nested, {})).toEqual({ blockedBy: 'tuplet-boundary' })
  const flat = createRangeSelection(score, 'neighbor-first', 'neighbor-last')!
  const clipboard = buildRangeClipboard(score, flat)!
  let id = 0
  const nextId = () => `pasted-${++id}`
  expect(buildRangePasteResult(score, nested, clipboard, nextId)).toEqual({ pasteBlockedBy: 'tuplet-boundary' })
  const toPlain = buildRangePasteResult(score, { type: 'event', eventId: 'target' }, clipboard, nextId)
  const pasted = applyScoreCommand(score, toPlain.command!)
  expect(validateVoiceTuplets(voiceOf(pasted.score))).toEqual([])
  expect(voiceOf(pasted.score).tuplets?.map(group => group.id)).toEqual(['source-group', 'inner', 'pasted-4', 'neighbor-group'])
  expect(voiceOf(pasted.score).tuplets?.filter(group => group.id !== 'pasted-4'))
    .toEqual([voice.tuplets![0], voice.tuplets![2], voice.tuplets![1]])
})

it('moves the ends of a slur and a closed tie with their triplet', () => {
  const score = fixture()
  const voice = voiceOf(score)
  const first = voice.events[0]
  if (first.type !== 'note') throw new Error('Expected a note at the start of the fixture')
  first.ties = { start: true }
  voice.events[1] = { ...first, id: 'source-rest', position: createTimePosition(slot), ties: { stop: true } }
  score.slurs = [{ id: 'tuplet-slur', startEventId: first.id, endEventId: 'source-last' }]
  const source = createRangeSelection(score, first.id, 'source-last')!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, source)!)
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, source, clipboard, {})!.command!)
  expect(cut.score.slurs).toEqual([])
  let id = 0
  const paste = buildRangePasteResult(cut.score, { type: 'event', eventId: 'target' }, clipboard, () => `move-${++id}`)
  const moved = applyScoreCommand(cut.score, paste.command!)
  expect(moved.score.slurs).toMatchObject([{ startEventId: 'move-1', endEventId: 'move-3' }])
  expect(createPlaybackTimeline(moved.score).events.find(event => event.eventId === 'move-1')?.durationBeats).toBeCloseTo(2 / 3)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
})

it('moves a contained alternating tremolo without leaving a pair on the source rests', () => {
  const score = fixture()
  const voice = voiceOf(score)
  voice.events[1] = createNote({
    id: 'middle-note', position: createTimePosition(slot), duration: tripletDuration, pitch: { step: 'F', octave: 4 }
  })
  voice.tuplets![0].eventIds[1] = 'middle-note'
  const pair: TremoloPair = { startEventId: 'source-first', endEventId: 'middle-note', marks: 2 }
  voice.tremoloPairs = [pair]
  expect(resolveTremoloPairs(voice)).toEqual([pair])
  const selection = createRangeSelection(score, 'source-first', 'source-last')!
  const clipboard = captureCutClipboard(score, buildRangeClipboard(score, selection)!)
  const command = buildCutWithContainedNotation(score, selection, clipboard, {})!.command!
  const cut = applyScoreCommand(score, command)
  expect(voiceOf(cut.score).tremoloPairs).toBeUndefined()
  let id = 0
  const paste = buildRangePasteResult(cut.score, { type: 'event', eventId: 'target' }, clipboard, () => `moved-${++id}`)
  const moved = applyScoreCommand(cut.score, paste.command!)
  expect(resolveTremoloPairs(voiceOf(moved.score))).toEqual([{ ...pair, startEventId: 'moved-1', endEventId: 'moved-2' }])
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
})
