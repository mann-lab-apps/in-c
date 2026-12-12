import { expect, it } from 'vitest'
import { TICKS_PER_QUARTER as T, applyScoreCommand, collectTiePairs, createDuration, createMeasure, createNote, createPart, createRest, createScore, createStaff, createTimePosition, createVoice, type Hairpin } from '../../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../../project/schema'
import { parseMusicXml, serializeMusicXml } from '../../../musicxml'
import { createPracticeLoopFixture } from '../../../testing/practice-loop-fixture'
import { serializeMidi } from '../midi/serialize-midi'
import { createPianoCommands } from '../playback/piano-transport'
import { createPlaybackTimeline } from '../playback/timeline'
import { buildCutWithContainedNotation, buildFilteredDeleteCommand, buildFilteredRangeCopyResult, buildRangeClipboard, buildRangePasteCommand, buildRangePasteResult, captureCutClipboard, createRangeSelection } from './editor-state'

const make = () => createScore({ parts: [createPart({ staves: [createStaff({ measures: [createMeasure({ voices: [createVoice({ events:
  (['C', 'D', 'E', 'F'] as const).map((step, i) => createNote({ id: `n${i}`, position: createTimePosition(i * T), pitch: { step, octave: 4 } }))
})] })] })] })] })
const events = (s: ReturnType<typeof make>) => s.parts[0].staves[0].measures[0].voices[0].events

it('cuts a contained octave shift and keeps the original rest positions through paste and undo', () => {
  const score = make()
  const octave = { id: 'octave', type: '8vb' as const, startEventId: 'n0', endEventId: 'n1' }
  score.octaveShifts = [octave]
  const source = createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, source)!
  const cut = buildCutWithContainedNotation(score, source, clipboard, {})
  expect(cut?.command).toBeDefined()
  const cleared = applyScoreCommand(score, cut!.command!)
  expect(cleared.score.octaveShifts).toBeUndefined()
  expect(events(cleared.score).slice(0, 2)).toEqual([
    createRest({ id: 'n0' }), createRest({ id: 'n1', position: createTimePosition(T) })
  ])
  expect(events(cleared.score).slice(2)).toEqual(events(score).slice(2))
  let id = 0
  const paste = buildRangePasteCommand(cleared.score, createRangeSelection(cleared.score, 'n0', 'n1')!,
    clipboard, () => `restored-${++id}`)!
  const restored = applyScoreCommand(cleared.score, paste)
  expect(restored.score.octaveShifts).toEqual([{ ...octave, id: 'restored-3', startEventId: 'restored-1', endEventId: 'restored-2' }])
  expect(serializeMidi(restored.score)).toEqual(serializeMidi(score))
  expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(cleared.score)
  expect(applyScoreCommand(cleared.score, cleared.undo).score).toEqual(score)
})

it('protects the pitch of a note whose onset shares the octave shift in another voice', () => {
  const score = make()
  score.octaveShifts = [{ id: 'octave', type: '8va', startEventId: 'n0', endEventId: 'n1' }]
  score.parts[0].staves[0].measures[0].voices.push(createVoice({ id: 'peer', events: [
    createNote({ id: 'peer-note', pitch: { step: 'F', octave: 4 }, duration: createDuration('whole') })
  ] }))
  const original = structuredClone(score)
  const source = createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, source)!
  expect(buildCutWithContainedNotation(score, source, clipboard, {})).toEqual({ cutBlockedByOctavePitch: true })
  expect(score).toEqual(original)
})

it.each(['onsets outside the shift', 'opposite shifts cancel'] as const)(
  'permits a contained cut when %s preserve the other voice pitches', condition => {
    const score = make()
    const shift = { id: 'raise', type: '8va' as const, startEventId: 'n1', endEventId: 'n2' }
    score.octaveShifts = [shift]
    const pitch = { step: 'A', octave: 4 } as const
    const peer = createVoice({ id: 'peer', events: [
      createNote({ id: 'held', pitch, duration: createDuration('half') }),
      ...(condition === 'opposite shifts cancel'
        ? [createNote({ id: 'inside', pitch, position: createTimePosition(2 * T) })]
        : [createRest({ id: 'gap', position: createTimePosition(2 * T) })]),
      createNote({ id: 'release', pitch, position: createTimePosition(3 * T) })
    ] })
    score.parts[0].staves[0].measures[0].voices.push(peer)
    if (condition === 'opposite shifts cancel') score.octaveShifts.push({ ...shift, id: 'lower', type: '8vb' })
    const source = createRangeSelection(score, 'n1', 'n2')!
    const clipboard = buildRangeClipboard(score, source)!
    const result = buildCutWithContainedNotation(score, source, clipboard, {})
    expect(result?.command).toBeDefined()
    const cut = applyScoreCommand(score, result!.command!)
    const peerIds = new Set(peer.events.map(event => event.id))
    const playback = (value: typeof score) => createPlaybackTimeline(value).events.filter(event => peerIds.has(event.eventId))
    expect(playback(cut.score)).toEqual(playback(score))
    expect(cut.score.octaveShifts).toBeUndefined()
    expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
  }
)

it('blocks a contained octave cut when it would also detach an overlapping octave endpoint', () => {
  const score = make()
  score.octaveShifts = [
    { id: 'contained', type: '8va', startEventId: 'n0', endEventId: 'n1' },
    { id: 'overlap', type: '8vb', startEventId: 'n1', endEventId: 'n2' }
  ]
  const source = createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, source)!
  expect(clipboard.octaveShifts?.map(span => span.id)).toEqual(['contained'])
  expect(buildCutWithContainedNotation(score, source, clipboard, {})).toEqual({ blockedByOctaveEndpoint: true })
})

it('protects a surviving voice when pasting a cut octave line and keeps ordinary copy staff-wide', () => {
  const score = make()
  score.octaveShifts = [{ id: 'source', type: '8va', startEventId: 'n0', endEventId: 'n1' }]
  score.parts[0].staves[0].measures[0].voices.push(createVoice({ id: 'peer', events: [
    createRest({ id: 'peer-rest', duration: createDuration('half') }),
    createNote({ id: 'peer-note', position: createTimePosition(2 * T), duration: createDuration('half'), pitch: { step: 'A', octave: 4 } })
  ] }))
  const source = createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, source)!
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, source, clipboard, {})!.command!)
  const unchanged = structuredClone(cut.score)
  const target = createRangeSelection(cut.score, 'n2', 'n3')!
  let id = 0
  const nextId = () => `paste-${++id}`
  expect(buildRangePasteResult(cut.score, target, captureCutClipboard(score, clipboard), nextId))
    .toEqual({ pasteBlockedBy: 'octave-staff-pitch' })
  expect(cut.score).toEqual(unchanged)
  const copyPaste = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, target, clipboard, nextId)!)
  expect(createPlaybackTimeline(copyPaste.score).events.find(event => event.eventId === 'peer-note')?.frequency).toBe(880)
})

it.each([
  { sourceLowers: false, targetRaises: true, added: 0, reused: 1 },
  { sourceLowers: true, targetRaises: false, added: 2, reused: undefined },
  { sourceLowers: true, targetRaises: true, blocked: true }
])('uses the net octave change after reuse when pasting a cut line (%j)', ({ sourceLowers, targetRaises, added, reused, blocked }) => {
  const score = make()
  const raise = { id: 'raise', type: '8va' as const, startEventId: 'n0', endEventId: 'n1' }
  score.octaveShifts = [
    raise,
    ...(sourceLowers ? [{ ...raise, id: 'lower', type: '8vb' as const }] : []),
    ...(targetRaises ? [{ ...raise, id: 'reused-line', startEventId: 'n2', endEventId: 'n3' }] : [])
  ]
  score.parts[0].staves[0].measures[0].voices.push(createVoice({ id: 'peer', events: [
    createRest({ id: 'peer-rest', duration: createDuration('half') }),
    createNote({ id: 'peer-note', position: createTimePosition(2 * T), duration: createDuration('half'), pitch: { step: 'A', octave: 4 } })
  ] }))
  const source = createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, source)!
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, source, clipboard, {})!.command!)
  const target = createRangeSelection(cut.score, 'n2', 'n3')!
  let id = 0
  const paste = buildRangePasteResult(cut.score, target, captureCutClipboard(score, clipboard), () => `paste-${++id}`)
  if (blocked) {
    expect(paste).toEqual({ pasteBlockedBy: 'octave-staff-pitch' })
    return
  }
  expect(paste).toMatchObject({ addedOctaveShiftCount: added, reusedOctaveShiftCount: reused })
  const result = applyScoreCommand(cut.score, paste.command!)
  const peerPitch = (value: typeof score) => createPlaybackTimeline(value).events.find(event => event.eventId === 'peer-note')?.frequency
  expect(peerPitch(result.score)).toBe(peerPitch(cut.score))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(cut.score)
})

it('pastes a cut one-note octave line between surviving onsets in another voice', () => {
  const score = make()
  score.octaveShifts = [{ id: 'source', type: '8va', startEventId: 'n0', endEventId: 'n0' }]
  score.parts[0].staves[0].measures[0].voices.push(createVoice({ id: 'peer', events: [
    createRest({ id: 'peer-rest' }),
    createNote({ id: 'peer-held', position: createTimePosition(T), duration: createDuration('half'), pitch: { step: 'A', octave: 4 } }),
    createNote({ id: 'peer-after', position: createTimePosition(3 * T), pitch: { step: 'B', octave: 4 } })
  ] }))
  const source = { type: 'event', eventId: 'n0' } as const
  const clipboard = buildRangeClipboard(score, source)!
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, source, clipboard, {})!.command!)
  let id = 0
  const paste = buildRangePasteResult(cut.score, { type: 'event', eventId: 'n2' }, captureCutClipboard(score, clipboard), () => `paste-${++id}`)
  expect(paste.addedOctaveShiftCount).toBe(1)
  const result = applyScoreCommand(cut.score, paste.command!)
  const peers = (value: typeof score) => createPlaybackTimeline(value).events.filter(event => event.eventId.startsWith('peer-'))
  expect(peers(result.score)).toEqual(peers(cut.score))
})

it('blocks a cut octave range when the destination would add another octave shift', () => {
  const score = make()
  score.octaveShifts = [
    { id: 'source', type: '8va', startEventId: 'n0', endEventId: 'n1' },
    { id: 'destination', type: '15ma', startEventId: 'n2', endEventId: 'n3' }
  ]
  const source = createRangeSelection(score, 'n0', 'n1')!
  const copied = buildRangeClipboard(score, source)!
  const clipboard = captureCutClipboard(score, copied)
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, source, clipboard, {})!.command!)
  const target = createRangeSelection(cut.score, 'n2', 'n3')!
  let id = 0
  const nextId = () => `paste-${++id}`
  expect(buildRangePasteResult(cut.score, target, clipboard, nextId)).toEqual({ pasteBlockedBy: 'cut-octave-pitch' })
  const ordinary = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, target, copied, nextId)!)
  expect(ordinary.score.octaveShifts?.map(span => span.type)).toEqual(['15ma', '8va'])
  const restored = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, source, clipboard, nextId)!)
  expect(serializeMidi(restored.score)).toEqual(serializeMidi(score))
  expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(cut.score)
})

it('preserves the octave of an interior cut note when its line stays in the source', () => {
  const score = make()
  const staff = createStaff({ id: 'destination-staff', measures: [
    createMeasure({ id: 'destination-measure', timeSignature: { beats: 1, beatType: 4 }, voices: [
      createVoice({ events: [createNote({ id: 'destination-note', pitch: { step: 'E', octave: 4 } })] }),
      createVoice({ id: 'peer', events: [createNote({ id: 'peer-anchor', pitch: { step: 'A', octave: 4 } })] })
    ] })
  ] })
  score.parts[0].staves.push(staff)
  score.octaveShifts = [
    { id: 'source', type: '8va', startEventId: 'n0', endEventId: 'n2' },
    { id: 'raise-both', type: '15ma', startEventId: 'peer-anchor', endEventId: 'peer-anchor' },
    { id: 'lower-one', type: '8vb', startEventId: 'peer-anchor', endEventId: 'peer-anchor' }
  ]
  const source = { type: 'event', eventId: 'n1' } as const
  const copied = buildRangeClipboard(score, source)!
  expect(copied.octaveShifts).toBeUndefined()
  const clipboard = captureCutClipboard(score, copied)
  const cut = applyScoreCommand(score, buildFilteredDeleteCommand(score, source, {})!)
  expect(cut.score.octaveShifts).toEqual(score.octaveShifts)
  let id = 0
  const nextId = () => `moved-${++id}`
  const plain = { type: 'event', eventId: 'n3' } as const
  expect(buildRangePasteResult(cut.score, plain, clipboard, nextId)).toEqual({ pasteBlockedBy: 'cut-octave-pitch' })
  expect(buildRangePasteResult(make(), plain, clipboard, nextId)).toEqual({ pasteBlockedBy: 'cut-octave-pitch' })
  const equalOctave = { type: 'event', eventId: 'destination-note' } as const
  const result = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, equalOctave, clipboard, nextId)!)
  const played = (value: typeof score, eventId: string) => createPlaybackTimeline(value).events
    .find(event => event.eventId === eventId)?.frequency
  expect(played(score, 'n1')).toBeDefined()
  expect(played(result.score, `moved-${id}`)).toBe(played(score, 'n1'))
  expect(played(result.score, 'peer-anchor')).toBe(played(score, 'peer-anchor'))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(cut.score)
})

it('blocks cut notes from a transposing part at a different sounding interval but allows copy', () => {
  const sourceScore = make()
  sourceScore.parts[0].staves[0].measures[0].transposition = { chromatic: -2, diatonic: -1 }
  const source = createRangeSelection(sourceScore, 'n0', 'n1')!
  const copied = buildRangeClipboard(sourceScore, source)!
  const cut = captureCutClipboard(sourceScore, copied)
  const destination = make()
  const target = createRangeSelection(destination, 'n2', 'n3')!
  let id = 0
  const nextId = () => `transposed-${++id}`
  expect(buildRangePasteResult(destination, target, cut, nextId)).toEqual({ pasteBlockedBy: 'cut-transposition' })
  const ordinary = applyScoreCommand(destination, buildRangePasteCommand(destination, target, copied, nextId)!)
  const copiedFrequency = createPlaybackTimeline(ordinary.score).events.at(2)?.frequency
  const originalFrequency = createPlaybackTimeline(sourceScore).events[0].frequency!
  expect(copiedFrequency).toBeCloseTo(originalFrequency * 2 ** (2 / 12))

  destination.parts[0].staves[0].measures[0].transposition = { chromatic: 10, octaveChange: -1 }
  const result = applyScoreCommand(destination, buildRangePasteCommand(destination, target, cut, nextId)!)
  const moved = new Set(events(result.score).slice(2).map(event => event.id))
  const pitches = createPlaybackTimeline(result.score).events.filter(event => moved.has(event.eventId)).map(event => event.frequency)
  expect(pitches).toEqual(createPlaybackTimeline(sourceScore).events.slice(0, 2).map(event => event.frequency))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(destination)
})

it.each(['note', 'chord'] as const)('copies and cuts a complete %s tie without sharing pitches or breaking undo', kind => {
  const score = make()
  for (const [index, event] of events(score).slice(0, 2).entries()) {
    if (event.type !== 'note') throw new Error('Expected a note in the fixture')
    event.pitch = { step: 'F', octave: 4, ...(index === 0 ? { alter: 1 } : {}) }
    event.ties = index === 0 ? { start: true } : { stop: true }
    if (kind === 'chord') {
      const third = { step: 'A', octave: 4 } as const
      event.pitches = index === 0 ? [event.pitch, third] : [third, event.pitch]
      event.pitch = event.pitches[0]
    }
  }
  const source = createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, source)
  expect(clipboard?.eventCount).toBe(2)
  const target = createRangeSelection(score, 'n2', 'n3')!
  let id = 0
  const paste = buildRangePasteResult(score, target, clipboard!, () => `paste-${++id}`)
  expect(paste.command).toBeDefined()
  const applied = applyScoreCommand(score, paste.command!)
  expect(collectTiePairs(applied.score)).toEqual([
    { fromEventId: 'n0', toEventId: 'n1' }, { fromEventId: 'paste-1', toEventId: 'paste-2' }
  ])
  const timeline = createPlaybackTimeline(applied.score)
  const first = timeline.events.find(event => event.eventId === 'n0')
  const second = timeline.events.find(event => event.eventId === 'paste-1')
  expect(first).toMatchObject({ durationBeats: 2 })
  expect(second).toMatchObject({ durationBeats: first?.durationBeats, frequencies: first?.frequencies })
  expect(timeline.events).toHaveLength(2)
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)

  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, source, clipboard!, {})!.command!)
  id = 0
  const moved = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, target, clipboard!, () => `paste-${++id}`)!)
  expect(collectTiePairs(moved.score)).toEqual([{ fromEventId: 'paste-1', toEventId: 'paste-2' }])
  const sounding = createPlaybackTimeline(moved.score).events.filter(event => event.frequency)
  expect(sounding).toEqual([second])
  const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(moved.score)))
  expect(reopened.score).toEqual(moved.score)
  expect(serializeMidi(parseMusicXml(serializeMusicXml(reopened.score)))).toEqual(serializeMidi(moved.score))
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
})

it('copies a respelled tie and preserves an existing following tie when the accidental changes', () => {
  const source = make()
  const [start, stop] = events(source)
  if (start.type !== 'note' || stop.type !== 'note') throw new Error('Expected a note in the fixture')
  start.pitch = { step: 'C', octave: 4, alter: 1 }
  start.ties = { start: true }
  stop.pitch = { step: 'D', octave: 4, alter: -1 }
  stop.ties = { stop: true }
  expect(collectTiePairs(source)).toEqual([{ fromEventId: 'n0', toEventId: 'n1', respellsPitch: true }])
  const clipboard = buildRangeClipboard(source, createRangeSelection(source, 'n0', 'n1')!)!

  const target = make()
  for (const [index, event] of events(target).slice(2).entries()) {
    if (event.type !== 'note') throw new Error('Expected a note in the fixture')
    event.pitch = { step: 'D', octave: 4 }
    event.ties = index === 0 ? { start: true } : { stop: true }
  }
  const original = createPlaybackTimeline(target).events.find(event => event.eventId === 'n2')
  let id = 0
  const command = buildRangePasteCommand(target, createRangeSelection(target, 'n0', 'n1')!, clipboard, () => `p${++id}`)
  expect(command).toBeDefined()
  const applied = applyScoreCommand(target, command!)
  expect(collectTiePairs(applied.score)).toEqual([
    { fromEventId: 'p1', toEventId: 'p2', respellsPitch: true }, { fromEventId: 'n2', toEventId: 'n3' }
  ])
  const timeline = createPlaybackTimeline(applied.score)
  expect(timeline.events).toHaveLength(2)
  expect(timeline.events[0]).toMatchObject({ eventId: 'p1', durationBeats: 2 })
  expect(timeline.events[1]).toEqual(original)
  const reopened = parseMusicXml(serializeMusicXml(applied.score))
  expect(serializeMidi(reopened)).toEqual(serializeMidi(applied.score))
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(target)
})

it('protects either truncated end of a longer chain and rejects unequal chord ties', () => {
  const score = make()
  for (const [index, note] of events(score).slice(0, 3).entries()) {
    if (note.type !== 'note') throw new Error('Expected a note in the fixture')
    note.pitch = { step: 'C', octave: 4 }
    note.ties = { start: index < 2, stop: index > 0 }
  }
  expect(buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)).toBeUndefined()
  expect(buildRangeClipboard(score, createRangeSelection(score, 'n1', 'n2')!)).toBeUndefined()
  const full = createRangeSelection(score, 'n0', 'n2')!
  expect(buildRangeClipboard(score, full)?.eventCount).toBe(3)
  const note = events(score)[1]
  if (note.type === 'note') note.pitches = [note.pitch, { step: 'E', octave: 4 }]
  expect(collectTiePairs(score)).toHaveLength(2)
  expect(buildRangeClipboard(score, full)).toBeUndefined()
})

it('cuts a tie and its timed hairpin while sustaining the following tie at its inherited pitch', () => {
  const score = make()
  for (const [index, event] of events(score).entries()) {
    if (event.type !== 'note') throw new Error('Expected a note in the fixture')
    event.pitch = { step: 'F', octave: 4, ...(index === 0 ? { alter: 1 } : {}) }
    event.ties = index % 2 === 0 ? { start: true } : { stop: true }
  }
  const measure = score.parts[0].staves[0].measures[0]
  const hairpin = { id: 'timed-cut', type: 'crescendo', startEventId: 'n0',
    endTime: { measureId: measure.id, voiceId: measure.voices[0].id, tick: 1.5 * T } } satisfies Hairpin
  score.hairpins = [hairpin]
  const selection = createRangeSelection(score, 'n0', 'n1')!
  score.slurs = [{ id: 'crosses-cut', startEventId: 'n1', endEventId: 'n2' }]
  const blocked = buildCutWithContainedNotation(score, selection, buildRangeClipboard(score, selection)!, {})
  expect(blocked).toEqual({ cutBlockedByOpenSpan: true })

  score.slurs = [{ id: 'following-slur', startEventId: 'n2', endEventId: 'n3' }]
  const before = createPlaybackTimeline(score).events.find(event => event.eventId === 'n2')
  const clipboard = buildRangeClipboard(score, selection)!
  expect(clipboard.hairpins).toEqual([hairpin])
  const cut = buildCutWithContainedNotation(score, selection, clipboard, {})!
  const after = applyScoreCommand(score, cut.command!)
  expect(after.score.hairpins).toEqual([])
  expect(after.score.slurs).toEqual(score.slurs)
  expect(collectTiePairs(after.score)).toEqual([{ fromEventId: 'n2', toEventId: 'n3' }])
  expect(createPlaybackTimeline(after.score).events.find(event => event.eventId === 'n2')).toEqual(before)
  expect(applyScoreCommand(after.score, after.undo).score).toEqual(score)

  let sequence = 0
  const restored = applyScoreCommand(after.score, buildRangePasteCommand(after.score, selection, clipboard,
    () => `restore-${++sequence}`)!).score
  expect(restored.hairpins?.[0]).toMatchObject({ startEventId: 'restore-1', endTime: hairpin.endTime })
  expect(collectTiePairs(restored)).toHaveLength(2)
  expect(serializeMidi(restored)).toEqual(serializeMidi(score))
})

it.each([false, true])('keeps an aligned destination tie when incoming tie flags are %s', incomingTie => {
  const score = make()
  for (const [index, note] of events(score).entries()) {
    if (note.type !== 'note') throw new Error('Expected a note in the fixture')
    note.pitch = { step: 'F', octave: 4, ...(index === 0 ? { alter: 1 } : {}) }
    if (incomingTie || index >= 2) note.ties = index % 2 === 0 ? { start: true } : { stop: true }
  }
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  const target = createRangeSelection(score, 'n2', 'n3')!
  let sequence = 0
  const result = buildRangePasteResult(score, target, clipboard, () => `replacement-${++sequence}`)
  expect(result.command).toBeDefined()
  const pasted = applyScoreCommand(score, result.command!)
  expect(collectTiePairs(pasted.score).slice(-1)).toEqual([{ fromEventId: 'replacement-1', toEventId: 'replacement-2' }])
  expect(serializeMidi(pasted.score)).toEqual(serializeMidi(score))
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(score)
})

it.each(['pitch', 'duration', 'rest', 'different tie'] as const)('protects a destination tie from incompatible %s', change => {
  const score = make()
  const source = make()
  for (const note of [...events(score), ...events(source)]) {
    if (note.type !== 'note') throw new Error('Expected a note in the fixture')
    note.pitch = { step: 'C', octave: 4 }
  }
  const [, first, last] = events(score)
  const [sourceFirst, sourceMiddle, sourceLast] = events(source)
  if (first.type !== 'note' || last.type !== 'note' || sourceFirst.type !== 'note' ||
      sourceMiddle.type !== 'note' || sourceLast.type !== 'note') throw new Error('Expected a note in the fixture')
  first.ties = { start: true }
  last.ties = { stop: true }
  if (change === 'pitch') sourceMiddle.pitch.alter = 1
  if (change === 'duration') {
    sourceMiddle.duration = createDuration('quarter', 1)
    sourceLast.position = createTimePosition(2.5 * T)
    sourceLast.duration = createDuration('eighth')
  }
  if (change === 'rest') events(source)[1] = createRest({ id: sourceMiddle.id, position: sourceMiddle.position })
  if (change === 'different tie') {
    sourceFirst.ties = { start: true }
    sourceMiddle.ties = { stop: true }
  }
  const before = structuredClone(score)
  const clipboard = buildRangeClipboard(source, createRangeSelection(source, 'n0', 'n2')!)!
  let id = 0
  expect(buildRangePasteResult(score, createRangeSelection(score, 'n0', 'n2')!, clipboard, () => `blocked-${++id}`))
    .toEqual({ pasteBlockedBy: 'destination-tie' })
  expect(score).toEqual(before)
})

it.each(['respelling', 'chord order'] as const)('compares the sounding pitches of a destination tie under %s', kind => {
  const destination = make()
  const source = make()
  for (const [index, note] of events(destination).slice(0, 2).entries()) {
    if (note.type !== 'note') throw new Error('Expected a note in the fixture')
    note.pitch = { step: 'C', octave: 4, alter: 1 }
    if (kind === 'chord order') note.pitches = [note.pitch, { step: 'E', octave: 4 }]
    note.ties = index === 0 ? { start: true } : { stop: true }
  }
  for (const [index, note] of events(source).slice(0, 2).entries()) {
    if (note.type !== 'note') throw new Error('Expected a note in the fixture')
    note.pitch = kind === 'respelling' && index === 1
      ? { step: 'D', octave: 4, alter: -1 } : { step: 'C', octave: 4, alter: 1 }
    if (kind === 'chord order') {
      note.pitches = [{ step: 'E', octave: 4 }, note.pitch]
      note.pitch = note.pitches[0]
    }
  }
  const copy = createRangeSelection(source, 'n0', 'n1')!
  const target = createRangeSelection(destination, 'n0', 'n1')!
  let id = 0
  const command = buildRangePasteCommand(destination, target, buildRangeClipboard(source, copy)!, () => `respell-${++id}`)
  expect(command).toBeDefined()
  const pasted = applyScoreCommand(destination, command!)
  const [tie] = collectTiePairs(pasted.score)
  expect(tie).toEqual({ fromEventId: 'respell-1', toEventId: 'respell-2',
    ...(kind === 'respelling' ? { respellsPitch: true } : {}) })
  const sustain = (score: typeof source) => {
    const event = createPlaybackTimeline(score).events[0]
    return { duration: event.durationBeats, pitches: [...event.frequencies!].sort((a, b) => a - b) }
  }
  expect(sustain(pasted.score)).toEqual(sustain(destination))
  const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(pasted.score))).score
  expect(sustain(parseMusicXml(serializeMusicXml(reopened)))).toEqual(sustain(destination))
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(destination)
})

it('protects a destination tie from an overlapping alternating tremolo and pastes a disjoint pair', () => {
  const source = make()
  const destination = make()
  const sourceVoice = source.parts[0].staves[0].measures[0].voices[0]
  for (const note of [...events(source).slice(0, 2), ...events(destination).slice(0, 2)]) {
    if (note.type !== 'note') throw new Error('Expected a note in the fixture')
    note.pitch = { step: 'C', octave: 4 }
  }
  const [start, stop] = events(destination)
  if (start.type !== 'note' || stop.type !== 'note') throw new Error('Expected a note in the fixture')
  start.ties = { start: true }
  stop.ties = { stop: true }
  sourceVoice.tremoloPairs = [{ startEventId: 'n0', endEventId: 'n1', marks: 2 }]
  const clipboard = buildRangeClipboard(source, createRangeSelection(source, 'n0', 'n1')!)!
  expect(clipboard.tremoloPairs).toEqual(sourceVoice.tremoloPairs)
  let id = 0
  expect(buildRangePasteResult(destination, createRangeSelection(destination, 'n0', 'n1')!, clipboard, () => `blocked-${++id}`))
    .toEqual({ pasteBlockedBy: 'tremolo-tie' })
  expect(collectTiePairs(destination)).toEqual([{ fromEventId: 'n0', toEventId: 'n1' }])

  sourceVoice.tremoloPairs = [{ startEventId: 'n2', endEventId: 'n3', marks: 2 }]
  const complete = createRangeSelection(source, 'n0', 'n3')!
  const paste = buildRangePasteCommand(destination, createRangeSelection(destination, 'n0', 'n3')!,
    buildRangeClipboard(source, complete)!, () => `safe-${++id}`)
  expect(paste).toBeDefined()
  const applied = applyScoreCommand(destination, paste!)
  const voice = applied.score.parts[0].staves[0].measures[0].voices[0]
  const [first, second, third, fourth] = voice.events
  expect(collectTiePairs(applied.score)).toEqual([{ fromEventId: first.id, toEventId: second.id }])
  expect(voice.tremoloPairs).toEqual([{ startEventId: third.id, endEventId: fourth.id, marks: 2 }])
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(applied.score))).score).toEqual(applied.score)
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(destination)
})

it('protects a partially selected destination tie and refuses a pasted tie crossing a staff octave boundary', () => {
  const score = make()
  for (const [i, note] of events(score).entries()) {
    if (note.type !== 'note') throw new Error('Expected a note in the fixture')
    note.pitch = { step: 'C', octave: 4 }
    note.ties = i % 2 === 0 ? { start: true } : { stop: true }
  }
  const source = createRangeSelection(score, 'n0', 'n1')!
  const target = createRangeSelection(score, 'n2', 'n3')!
  const clipboard = buildRangeClipboard(score, source)!
  let id = 0
  const createId = () => `blocked-${++id}`
  expect(buildRangePasteResult(score, createRangeSelection(score, 'n1', 'n2')!, clipboard, createId))
    .toEqual({ pasteBlockedBy: 'destination-tie' })
  expect(id).toBe(0)
  for (const note of events(score).slice(2)) if (note.type === 'note') delete note.ties
  const measure = score.parts[0].staves[0].measures[0]
  measure.voices.push(createVoice({ id: 'voice-2', events: [0, 1, 2, 3].map(i =>
    createNote({ id: `v2-${i}`, position: createTimePosition(i * T), pitch: { step: 'F', octave: 4 } })) }))
  score.octaveShifts = [{ id: 'octave', type: '8va', startEventId: 'v2-0', endEventId: 'v2-2' }]
  const before = structuredClone(score)
  expect(buildRangePasteResult(score, target, clipboard, createId)).toEqual({ pasteBlockedBy: 'pasted-tie' })
  expect(score).toEqual(before)
})

it('reuses the destination hairpin ID on a repeated paste and keeps it through Native and undo', () => {
  const score = make()
  score.hairpins = [{ id: 'source', type: 'crescendo', startEventId: 'n0', endEventId: 'n1', endAnchor: 'onset',
    engraving: { placement: 'below', offsetX: 0, height: 3 } }]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  let sequence = 0
  const id = () => `paste-${++sequence}`
  const first = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, id)
  expect(first.addedHairpinCount).toBe(1)
  const firstScore = applyScoreCommand(score, first.command!).score
  const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(firstScore)))
  const second = buildRangePasteResult(reopened.score, createRangeSelection(reopened.score, 'paste-1', 'paste-2')!,
    clipboard, id)
  expect(second).toMatchObject({ addedHairpinCount: 0, reusedHairpinCount: 1, reconnectedHairpinCount: 1 })
  const secondScore = applyScoreCommand(reopened.score, second.command!)
  expect(secondScore.score.hairpins).toEqual([
    ...score.hairpins, { ...firstScore.hairpins![1], startEventId: 'paste-4', endEventId: 'paste-5' }
  ])
  expect(serializeMidi(secondScore.score)).toEqual(serializeMidi(firstScore))
  const exchanged = parseMusicXml(serializeMusicXml(secondScore.score))
  expect(exchanged.hairpins).toHaveLength(2)
  expect(serializeMidi(exchanged)).toEqual(serializeMidi(firstScore))
  const undo = applyScoreCommand(secondScore.score, secondScore.undo)
  expect(undo.score).toEqual(firstScore)
  expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(secondScore.score)
})

it('matches existing equivalent hairpins one-to-one and keeps those already present', () => {
  const score = make()
  const source = { id: 'first-source', type: 'crescendo' as const, startEventId: 'n0', endEventId: 'n1' }
  const destination = { ...source, id: 'existing', startEventId: 'n2', endEventId: 'n3' }
  score.hairpins = [source, { ...source, id: 'second-source' }, destination]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  let sequence = 0
  const id = () => `paste-${++sequence}`
  const first = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, id)
  expect(first).toMatchObject({ reconnectedHairpinCount: 1, reusedHairpinCount: 1, addedHairpinCount: 1 })
  const pasted = applyScoreCommand(score, first.command!).score
  const second = buildRangePasteResult(pasted, createRangeSelection(pasted, 'paste-1', 'paste-2')!, clipboard, id)
  expect(second).toMatchObject({ reconnectedHairpinCount: 2, reusedHairpinCount: 2, addedHairpinCount: 0 })
  const repeated = applyScoreCommand(pasted, second.command!).score
  expect(repeated.hairpins?.map(span => span.id)).toEqual(['first-source', 'second-source', 'existing', 'paste-3'])
})

it.each(['empty engraving', 'kind', 'role', 'manual zero', 'placement', 'geometry', 'timed stop', 'different tick'] as const)(
  'compares %s before reusing a destination hairpin', difference => {
    const score = make()
    const measure = score.parts[0].staves[0].measures[0]
    const source = { id: 'source', type: 'crescendo' as const, startEventId: 'n0', endEventId: 'n1' }
    const sourceTimed = { ...source, endEventId: undefined,
      endTime: { measureId: measure.id, voiceId: measure.voices[0].id, tick: T } }
    const destination = { ...source, id: 'target', startEventId: 'n2', endEventId: 'n3' }
    let changed: Hairpin = destination
    if (difference === 'empty engraving') changed = { ...destination, engraving: {} }
    if (difference === 'kind') changed = { ...destination, type: 'diminuendo' }
    if (difference === 'role') changed = { ...destination, endAnchor: 'onset' }
    if (difference === 'manual zero') changed = { ...destination, engraving: { offsetX: 0 } }
    if (difference === 'placement') changed = { ...destination, engraving: { placement: 'above' } }
    if (difference === 'geometry') changed = { ...destination, engraving: { offsetY: 2, height: 3 } }
    if (difference === 'timed stop' || difference === 'different tick') changed = { ...destination, endEventId: undefined,
      endTime: { ...sourceTimed.endTime, tick: difference === 'timed stop' ? 3 * T : 3.5 * T } }
    score.hairpins = [difference === 'different tick' ? sourceTimed : source, changed]
    const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
    let sequence = 0
    const paste = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `paste-${++sequence}`)
    expect(paste.reconnectedHairpinCount).toBe(1)
    const reused = difference === 'empty engraving'
    expect(paste.addedHairpinCount).toBe(reused ? 0 : 1)
    expect(paste.reusedHairpinCount).toBe(reused ? 1 : undefined)
    expect(applyScoreCommand(score, paste.command!).score.hairpins?.map(span => span.id))
      .toEqual(reused ? ['source', 'target'] : ['source', 'target', 'paste-3'])
  }
)

it.each([1.5, 2])('preserves a destination timed hairpin ending at beat %s in a partial bar', endBeat => {
  const score = make()
  const measure = score.parts[0].staves[0].measures[0]
  const copied = { id: 'source-span', type: 'crescendo' as const, startEventId: 'n0',
    endEventId: 'n1', endAnchor: 'onset' as const }
  const existing = { id: 'target-timed', type: 'diminuendo' as const, startEventId: 'n2',
    endTime: { measureId: measure.id, voiceId: measure.voices[0].id, tick: (2 + endBeat) * T },
    engraving: { placement: 'above' as const, offsetY: -2 } }
  score.hairpins = [copied, existing]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  let sequence = 0
  const result = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `new-${++sequence}`)
  expect(result).toMatchObject({ reconnectedHairpinCount: 1, addedHairpinCount: 1 })
  const applied = applyScoreCommand(score, result.command!)
  expect(applied.score.hairpins).toEqual([copied,
    { ...existing, startEventId: 'new-1' },
    { ...copied, id: 'new-3', startEventId: 'new-1', endEventId: 'new-2' }
  ])
  const project = createNativeProject(applied.score)
  expect(project.version).toBe(3)
  expect(decodeNativeProject(encodeNativeProject(project))).toEqual(project)
  const restored = applyScoreCommand(applied.score, applied.undo)
  expect(restored.score).toEqual(score)
  expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(applied.score)
  const reimported = parseMusicXml(serializeMusicXml(applied.score))
  const target = reimported.parts[0].staves[0].measures[0]
  expect(reimported.hairpins?.find(span => span.type === 'diminuendo')).toMatchObject({
    startEventId: target.voices[0].events[2].id,
    endTime: { measureId: target.id, voiceId: target.voices[0].id, tick: (2 + endBeat) * T }
  })
  expect(serializeMidi(reimported)).toEqual(serializeMidi(applied.score))
})

it.each(['outside', 'different voice', 'missing onset', 'different kind'] as const)(
  'protects a timed destination with %s', condition => {
    const score = createPracticeLoopFixture()
    const measure = score.parts[1].staves[0].measures[0]
    if (condition === 'different voice') measure.voices.push(createVoice({ id: 'voice-2', events: [
      createRest({ id: 'voice-two-rest', duration: createDuration('whole') })
    ] }))
    score.hairpins = [{
      id: 'target-timed', type: 'crescendo', startEventId: condition === 'missing onset' ? 'lower-note-1' : 'lower-note-0',
      endTime: { measureId: measure.id, voiceId: condition === 'different voice' ? 'voice-2' : measure.voices[0].id,
        tick: (condition === 'outside' ? 2.5 : 1.75) * T }
    }]
    if (condition === 'missing onset' || condition === 'different kind') {
      const source = score.parts[0].staves[0].measures[0].voices[0].events
      source.splice(0, 2, condition === 'missing onset'
        ? { ...source[0], duration: createDuration('half') }
        : createRest({ id: 'upper-note-0', duration: createDuration('half') }))
    }
    const source = condition === 'missing onset' || condition === 'different kind'
      ? { type: 'event' as const, eventId: 'upper-note-0' }
      : createRangeSelection(score, 'upper-note-0', 'upper-note-1')!
    const original = structuredClone(score)
    const clipboard = buildRangeClipboard(score, source)!
    let sequence = 0
    const result = buildRangePasteResult(score, createRangeSelection(score, 'lower-note-0', 'lower-note-1')!, clipboard,
      () => `new-${++sequence}`)
    expect(result).toEqual({ blockedBySpanAnchor: true })
    expect(score).toEqual(original)
  }
)

it.each(['onset', 'release', undefined] as const)('reconnects an existing complete hairpin with role %s and copies the source hairpin', endAnchor => {
  const score = make()
  const source = { id: 'source-span', type: 'crescendo' as const, startEventId: 'n0', endEventId: 'n1', endAnchor: 'onset' as const }
  const target = { id: 'target-span', type: 'diminuendo' as const, startEventId: 'n2', endEventId: 'n3',
    ...(endAnchor ? { endAnchor } : {}), engraving: { offsetY: 2, height: 3 } }
  score.hairpins = [source, target]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  let id = 0
  const plan = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `paste-${++id}`)
  expect(plan).toMatchObject({ reconnectedHairpinCount: 1, addedHairpinCount: 1 })
  const applied = applyScoreCommand(score, plan.command!)
  expect(applied.score.hairpins).toEqual([
    source,
    { ...target, startEventId: 'paste-1', endEventId: 'paste-2' },
    { ...source, id: 'paste-3', startEventId: 'paste-1', endEventId: 'paste-2' }
  ])
  const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(applied.score)))
  expect(reopened.score).toEqual(applied.score)
  const exchanged = parseMusicXml(serializeMusicXml(reopened.score))
  expect(exchanged.hairpins?.map(span => span.endAnchor)).toEqual(['onset', endAnchor, 'onset'])
  expect(serializeMidi(exchanged)).toEqual(serializeMidi(reopened.score))
  const undo = applyScoreCommand(applied.score, applied.undo)
  expect(undo.score).toEqual(score)
  expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(applied.score)
  expect(buildRangePasteResult(score, createRangeSelection(score, 'n0', 'n1')!, clipboard, () => 'unused'))
    .toEqual({ blockedBySpanAnchor: true })
  const octave = { id: 'octave', type: '8va' as const, startEventId: 'n2', endEventId: 'n3' }
  score.octaveShifts = [octave]
  const octaveResult = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `combined-${++id}`)
  expect(octaveResult.command).toBeDefined()
  const combined = applyScoreCommand(score, octaveResult.command!)
  const [first, second] = events(combined.score).slice(2)
  expect(combined.score.octaveShifts).toEqual([{ ...octave, startEventId: first.id, endEventId: second.id }])
  expect(combined.score.hairpins?.find(span => span.id === target.id))
    .toEqual({ ...target, startEventId: first.id, endEventId: second.id })
  expect(applyScoreCommand(combined.score, combined.undo).score).toEqual(score)
})

it.each([
  ['onset', 'note', true], ['release', 'note', false], [undefined, 'note', false], ['onset', 'rest', false]
] as const)('matches the existing %s end to the same position and compatible %s', (endAnchor, type, allowed) => {
  const score = createPracticeLoopFixture()
  const source = score.parts[0].staves[0].measures[0].voices[0].events
  const ending = { ...source[2], duration: createDuration('half') }
  source.splice(2, 2, type === 'rest'
    ? createRest({ id: ending.id, position: ending.position, duration: ending.duration })
    : ending)
  const target = { id: 'target-span', type: 'crescendo' as const, startEventId: 'lower-note-0', endEventId: 'lower-note-2',
    ...(endAnchor ? { endAnchor } : {}) }
  score.hairpins = [target]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'upper-note-0', 'upper-note-2')!)!
  let id = 0
  const plan = buildRangePasteResult(score, createRangeSelection(score, 'lower-note-0', 'lower-note-3')!, clipboard, () => `paste-${++id}`)
  if (!allowed) {
    expect(plan).toEqual({ blockedBySpanAnchor: true })
    return
  }
  expect(plan.reconnectedHairpinCount).toBe(1)
  expect(applyScoreCommand(score, plan.command!).score.hairpins).toEqual([
    { ...target, startEventId: 'paste-1', endEventId: 'paste-3' }
  ])
})

it.each(['release', undefined] as const)('copies both endpoints with role %s, new IDs and one undo', endAnchor => {
  const score = make()
  const span = { id: 'source-span', type: 'crescendo' as const, startEventId: 'n0', endEventId: 'n1',
    ...(endAnchor ? { endAnchor } : {}), engraving: { offsetX: -.5, height: 2 } }
  score.hairpins = [span]
  const original = createNativeProject(score)
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  let id = 0
  const plan = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `copied-${++id}`)
  expect(plan.addedHairpinCount).toBe(1)
  const result = applyScoreCommand(score, plan.command!)
  expect(result.score.hairpins).toEqual([
    span, { ...span, id: 'copied-3', startEventId: 'copied-1', endEventId: 'copied-2' }
  ])
  const native = decodeNativeProject(encodeNativeProject(createNativeProject(result.score)))
  expect(native.version).toBe(2)
  expect(native.score.hairpins).toEqual(result.score.hairpins)
  const reopened = parseMusicXml(serializeMusicXml(native.score))
  expect(reopened.hairpins?.map(hairpin => hairpin.endAnchor)).toEqual([endAnchor, endAnchor])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(native.score))
  const timeline = createPlaybackTimeline(native.score)
  const velocity = (eventId: string) => {
    const { velocityStart, velocityEnd } = timeline.events.find(event => event.eventId === eventId)!
    return [velocityStart, velocityEnd]
  }
  const [startVelocity, endVelocity] = velocity('copied-2')
  expect([startVelocity, endVelocity]).toEqual(velocity('n1'))
  expect(endVelocity).toBeGreaterThan(startVelocity)
  const undone = applyScoreCommand(result.score, result.undo)
  expect(createNativeProject(undone.score)).toEqual(original)
  expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(result.score)
  expect(createNativeProject(score)).toEqual(original)

  const fragment = buildRangeClipboard(score, { type: 'event', eventId: 'n0' })!
  const partial = buildRangePasteResult(score, { type: 'event', eventId: 'n2' }, fragment, () => 'fragment')
  expect(partial.addedHairpinCount).toBeUndefined()
  expect(applyScoreCommand(score, partial.command!).score.hairpins).toEqual([span])
})

it('copies a legacy ending on a selected rest and omits it when filtering out the rest', () => {
  const score = make()
  events(score)[1] = createRest({ id: 'n1', position: createTimePosition(T) })
  const span = { id: 'rest-ending', type: 'diminuendo' as const, startEventId: 'n0', endEventId: 'n1' }
  score.hairpins = [span]
  const source = createRangeSelection(score, 'n0', 'n1')!
  const { clipboard } = buildFilteredRangeCopyResult(score, source, {})
  expect(clipboard?.hairpins).toEqual([span])
  const filtered = buildFilteredRangeCopyResult(score, source, { eventTypes: 'notes' }).clipboard
  expect(filtered?.eventCount).toBe(1)
  expect(filtered?.hairpins).toBeUndefined()

  let id = 0
  const target = createRangeSelection(score, 'n2', 'n3')!
  const command = buildRangePasteCommand(score, target, clipboard!, () => `rest-copy-${++id}`)!
  const pasted = applyScoreCommand(score, command).score
  expect(pasted.hairpins?.[1]).toEqual({ ...span, id: 'rest-copy-3',
    startEventId: 'rest-copy-1', endEventId: 'rest-copy-2' })
  expect(events(pasted)[3]).toMatchObject({ id: 'rest-copy-2', type: 'rest' })
  const reopened = parseMusicXml(serializeMusicXml(pasted))
  expect(reopened.hairpins?.[1].endEventId).toBe(events(reopened)[3].id)
  expect(reopened.hairpins?.[1].endAnchor).toBeUndefined()
})

it.each([['n0', 'n0'], ['n1', 'n0']] as const)('omits a nonforward legacy span from %s to %s', (startEventId, endEventId) => {
  const score = make()
  score.hairpins = [{ id: 'invalid-order', type: 'crescendo', startEventId, endEventId }]
  const selection = createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, selection)
  expect(clipboard?.eventCount).toBe(2)
  expect(clipboard?.hairpins).toBeUndefined()
})

it.each([[2.5, true], [3, true], [3.5, false]] as const)(
  'copies a timed ending at beat %s only when the selected rhythm includes it', (endBeat, included) => {
    const score = createPracticeLoopFixture()
    const span = { id: 'time-hairpin', startEventId: 'upper-note-1', type: 'crescendo' as const,
      endTime: { measureId: 'upper-bar-0', voiceId: 'upper-voice', tick: endBeat * T },
      engraving: { offsetY: 1, height: 3 } }
    score.hairpins = [span]
    const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'upper-note-1', 'upper-note-2')!)!
    expect(clipboard.hairpins?.length ?? 0).toBe(Number(included))
    expect(buildRangeClipboard(score, { type: 'event', eventId: 'upper-note-2' })?.hairpins).toBeUndefined()
    let id = 0
    const planned = buildRangePasteResult(score, createRangeSelection(score, 'lower-note-6', 'lower-note-7')!,
      clipboard, () => `copied-${++id}`)
    expect(planned.addedHairpinCount ?? 0).toBe(Number(included))
    const applied = applyScoreCommand(score, planned.command!)
    if (included) {
      expect(applied.score.hairpins).toEqual([span, {
        ...span, id: 'copied-3', startEventId: 'copied-1',
        endTime: { measureId: 'lower-bar-1', voiceId: 'lower-voice', tick: (endBeat + 1) * T }
      }])
    } else expect(applied.score.hairpins).toEqual([span])
    const native = createNativeProject(applied.score)
    expect(native.version).toBe(3)
    expect(decodeNativeProject(encodeNativeProject(native))).toEqual(native)
    expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
    if (endBeat !== 2.5) return
    const timeline = createPlaybackTimeline(native.score)
    const held = timeline.events.find(event => event.eventId === 'copied-2')!
    expect(held.velocityEndBeat).toBe(held.startBeat + .5)
    const on = createPianoCommands(timeline, 0, 120, {}).find(command =>
      command.type === 'on' && command.time === held.startBeat / 2 && command.velocityCurve)
    expect(on?.velocityCurve?.at(-1)?.after).toBe(.25)
    const exchanged = parseMusicXml(serializeMusicXml(native.score))
    const target = exchanged.parts[1].staves[0].measures[1]
    expect(exchanged.hairpins?.find(hairpin => hairpin.endTime?.measureId === target.id)?.endTime)
      .toEqual({ measureId: target.id, voiceId: target.voices[0].id, tick: 3.5 * T })
  }
)

it('uses the filtered rhythm and voice when deciding whether a timed ending is copied', () => {
  const score = createPracticeLoopFixture()
  const measure = score.parts[0].staves[0].measures[0]
  const source = measure.voices[0]
  const endingRest = source.events[2]
  source.events[2] = createRest({ id: endingRest.id, position: endingRest.position, duration: endingRest.duration })
  measure.voices.push(createVoice({ id: 'other-voice', events: [
    createRest({ id: 'other-rest', position: { tick: 0 }, duration: createDuration('whole') })
  ] }))
  score.hairpins = [
    { id: 'same-voice-end', startEventId: 'upper-note-1', type: 'crescendo',
      endTime: { measureId: measure.id, voiceId: source.id, tick: 2.5 * T } },
    { id: 'other-voice-end', startEventId: 'upper-note-1', type: 'crescendo',
      endTime: { measureId: measure.id, voiceId: 'other-voice', tick: 2.5 * T } }
  ]
  const selection = createRangeSelection(score, 'upper-note-1', 'upper-note-2')!
  expect(buildRangeClipboard(score, selection)?.hairpins?.map(span => span.id)).toEqual(['same-voice-end'])
  const { clipboard } = buildFilteredRangeCopyResult(score, selection, { eventTypes: 'notes' })
  expect(clipboard?.eventCount).toBe(1)
  expect(clipboard?.hairpins).toBeUndefined()
  score.hairpins[0].endTime!.tick = 1.75 * T
  expect(buildRangeClipboard(score, { type: 'event', eventId: 'upper-note-1' })?.hairpins?.map(span => span.id))
    .toEqual(['same-voice-end'])
})

it.each(['single', 'range', 'rest'] as const)('cleans only invalidated slur endpoints during %s paste', mode => {
  const score = make()
  if (mode === 'rest') events(score)[0] = createRest({ id: 'n0', position: createTimePosition(0) })
  score.slurs = [{ id: 'affected', startEventId: 'n2', endEventId: 'n3', number: 7, engraving: { offsetY: 0, height: 4 } }]
  if (mode !== 'rest') score.slurs.push({ id: 'neighbor', startEventId: 'n0', endEventId: 'n1', engraving: { offsetY: -2 } })
  const original = createNativeProject(score), clipboard = buildRangeClipboard(score, mode === 'range' ? createRangeSelection(score, 'n0', 'n1')! : { type: 'event', eventId: 'n0' })!
  let id = 0
  const { command, addedSlurCount, removedSlurCount, reconnectedSlurCount } = buildRangePasteResult(score,
    mode === 'range' ? createRangeSelection(score, 'n2', 'n3')! : { type: 'event', eventId: 'n2' }, clipboard, () => `pasted-${++id}`)
  expect(command).toBeDefined()
  expect(removedSlurCount).toBe(mode === 'range' ? undefined : 1)
  expect(reconnectedSlurCount).toBe(mode === 'range' ? 1 : undefined)
  expect(addedSlurCount).toBe(mode === 'range' ? 1 : undefined)
  const result = applyScoreCommand(score, command!)
  expect(() => createNativeProject(result.score)).not.toThrow()
  const slurs = mode === 'rest' ? [] : [score.slurs[1]]
  if (mode === 'range') {
    slurs.unshift({ ...score.slurs[0], startEventId: 'pasted-1', endEventId: 'pasted-2' })
    slurs.push({ ...score.slurs[1], id: 'pasted-3', startEventId: 'pasted-1', endEventId: 'pasted-2' })
    const repeat = buildRangePasteResult(result.score, createRangeSelection(result.score, 'pasted-1', 'pasted-2')!,
      clipboard, () => `pasted-${++id}`)
    expect(repeat).toMatchObject({ reconnectedSlurCount: 2, addedSlurCount: 0, reusedSlurCount: 1 })
    const repeated = applyScoreCommand(result.score, repeat.command!)
    expect(repeated.score.slurs).toEqual(slurs.map(slur => slur.id === 'neighbor' ? slur :
      { ...slur, startEventId: 'pasted-4', endEventId: 'pasted-5' }))
    expect(applyScoreCommand(repeated.score, repeated.undo).score).toEqual(result.score)
  }
  expect(result.score.slurs).toEqual(slurs)
  expect(createNativeProject(applyScoreCommand(result.score, result.undo).score)).toEqual(original)
  expect(createNativeProject(score)).toEqual(original)
})

it.each(['missing onset', 'rest at endpoint'] as const)('cleans a destination slur when the paste has a %s', condition => {
  const score = make()
  const before = events(score)
  if (condition === 'missing onset') {
    before[0].duration = createDuration('half')
    before.splice(1, 1)
  } else {
    before[1] = createRest({ id: 'n1', position: createTimePosition(T) })
  }
  const measure = score.parts[0].staves[0].measures[0]
  measure.voices.push(createVoice({ id: 'other-voice', events: [0, 1, 2, 3].map(i =>
    createNote({ id: `v2-${i}`, position: createTimePosition(i * T), pitch: { step: 'A', octave: 4 } })) }))
  const other = { id: 'other-slur', startEventId: 'v2-2', endEventId: 'v2-3', number: 4 }
  score.slurs = [{ id: 'replaced', startEventId: 'n2', endEventId: 'n3' }, other]
  score.octaveShifts = [{ id: 'other-octave', type: '8va', startEventId: 'v2-2', endEventId: 'v2-3' }]
  score.hairpins = [{ id: 'other-hairpin', type: 'crescendo', startEventId: 'v2-2', endEventId: 'v2-3' }]
  const source = condition === 'missing onset' ? { type: 'event' as const, eventId: 'n0' }
    : createRangeSelection(score, 'n0', 'n1')!
  const clipboard = buildRangeClipboard(score, source)!
  let id = 0
  const plan = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `new-${++id}`)
  expect(plan.removedSlurCount).toBe(1)
  expect(plan.reconnectedSlurCount).toBeUndefined()
  const result = applyScoreCommand(score, plan.command!)
  expect(result.score.slurs).toEqual([other])
  expect(result.score.hairpins).toEqual(score.hairpins)
  expect(result.score.octaveShifts).toEqual(score.octaveShifts)
  expect(result.score.parts[0].staves[0].measures[0].voices[1]).toEqual(measure.voices[1])
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
})

it.each(['same range', 'partial overlap'] as const)('reconnects the matching destination slur for %s', overlap => {
  const score = make()
  const sourceSlur = { id: 'source-slur', startEventId: 'n0', endEventId: 'n1', number: 3, engraving: { offsetY: 0 } }
  const targetSlur = { ...sourceSlur, id: 'target-slur', startEventId: 'n1', endEventId: 'n2', number: 7 }
  score.slurs = overlap === 'same range' ? [sourceSlur] : [sourceSlur, targetSlur]
  const source = createRangeSelection(score, 'n0', 'n1')!
  const target = overlap === 'same range' ? source : createRangeSelection(score, 'n1', 'n2')!
  const clipboard = buildRangeClipboard(score, source)!
  let id = 0
  const plan = buildRangePasteResult(score, target, clipboard, () => `new-${++id}`)
  expect(plan.reconnectedSlurCount).toBe(1)
  const anchors = { startEventId: 'new-1', endEventId: 'new-2' }
  const result = applyScoreCommand(score, plan.command!)
  if (overlap === 'same range') {
    expect(plan).toMatchObject({ addedSlurCount: 0, reusedSlurCount: 1 })
    expect(plan.removedSlurCount).toBeUndefined()
    expect(result.score.slurs).toEqual([{ ...sourceSlur, ...anchors }])
  } else {
    expect(plan).toMatchObject({ removedSlurCount: 1, addedSlurCount: 1 })
    expect(result.score.slurs).toEqual([{ ...targetSlur, ...anchors }, { ...sourceSlur, ...anchors, id: 'new-3' }])
  }
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
})

it('copies a contained slur across a rest and protects a filtered gap', () => {
  const score = make()
  events(score)[1] = createRest({ id: 'n1', position: createTimePosition(T) })
  const span = { id: 'slur', startEventId: 'n0', endEventId: 'n2' }
  score.slurs = [span]
  const range = createRangeSelection(score, 'n0', 'n2')!
  expect(buildRangeClipboard(score, range)?.slurs).toEqual([span])
  expect(buildFilteredRangeCopyResult(score, range, { eventTypes: 'notes' })).toEqual({ blockedBy: 'filtered-gap' })
  expect(buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)?.slurs).toBeUndefined()
})

it.each(['note', 'rest'] as const)('rejects a paste that removes the ID of a %s hairpin endpoint', mode => {
  const score = make()
  if (mode === 'rest') events(score)[2] = createRest({ id: 'n2', position: createTimePosition(2 * T) })
  score.hairpins = [{ id: 'keep', startEventId: 'n2', endEventId: 'n3', type: 'crescendo', engraving: { offsetY: 0, height: 4 } }]
  const original = createNativeProject(score), clipboard = buildRangeClipboard(score, { type: 'event', eventId: 'n0' })!
  const command = buildRangePasteCommand(score, { type: 'event', eventId: 'n2' }, clipboard, () => 'pasted')
  if (command) expect(() => createNativeProject(applyScoreCommand(score, command).score)).not.toThrow()
  expect(command).toBeUndefined(); expect(createNativeProject(score)).toEqual(original)
})

it.each(['8va', '8vb', '15ma', '15mb'] as const)('rejects a paste that removes a %s endpoint without rewriting source pitches', type => {
  const score = make(); score.octaveShifts = [{ id: 'keep', type, startEventId: 'n2', endEventId: 'n3' }]
  const original = createNativeProject(score), clipboard = buildRangeClipboard(score, { type: 'event', eventId: 'n0' })!
  const command = buildRangePasteCommand(score, { type: 'event', eventId: 'n2' }, clipboard, () => 'pasted')
  if (command) expect(() => createNativeProject(applyScoreCommand(score, command).score)).not.toThrow()
  expect(command).toBeUndefined(); expect(createNativeProject(score)).toEqual(original)
})

it.each([['8va', 12], ['8vb', -12], ['15ma', 24], ['15mb', -24]] as const)(
  'keeps the %s ID and sounding range when both destination endpoints match', (type, shift) => {
    const score = make()
    const measure = score.parts[0].staves[0].measures[0]
    measure.voices.push(createVoice({ id: 'neighbor', events: [0, 1, 2, 3].map(index =>
      createNote({ id: `peer-${index}`, position: createTimePosition(index * T), pitch: { step: 'F', octave: 4 } })) }))
    const octave = { id: 'kept-octave', type, startEventId: 'n2', endEventId: 'n3' }
    score.octaveShifts = [octave]
    const copy = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
    let id = 0
    const result = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, copy, () => `paste-${++id}`)
    expect(result.command).toBeDefined()
    const pasted = applyScoreCommand(score, result.command!)
    expect(pasted.score.octaveShifts).toEqual([{ ...octave, startEventId: 'paste-1', endEventId: 'paste-2' }])
    const sounding = createPlaybackTimeline(pasted.score)
    const notes = sounding.events.filter(event => event.eventId.startsWith('paste-'))
    expect(notes.map(event => Math.round(69 + 12 * Math.log2(event.frequency! / 440)))).toEqual([60 + shift, 62 + shift])
    expect(sounding.events.filter(event => event.voiceId === 'neighbor')).toEqual(
      createPlaybackTimeline(score).events.filter(event => event.voiceId === 'neighbor'))
    const repeated = buildRangePasteCommand(pasted.score, createRangeSelection(pasted.score, 'paste-1', 'paste-2')!,
      copy, () => `paste-${++id}`)
    expect(repeated).toBeDefined()
    const second = applyScoreCommand(pasted.score, repeated!)
    expect(second.score.octaveShifts).toEqual([{ ...octave, startEventId: 'paste-3', endEventId: 'paste-4' }])
    const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(second.score))).score
    expect(serializeMidi(reopened)).toEqual(serializeMidi(pasted.score))
    expect(applyScoreCommand(second.score, second.undo).score).toEqual(pasted.score)
    expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(score)
  }
)

it.each(['shorter ending', 'rest at ending', 'partially selected second line'] as const)(
  'keeps the original octave interval when pasting with %s', change => {
    const score = make()
    score.octaveShifts = [{ id: 'first-octave', type: '8va', startEventId: 'n2', endEventId: 'n3' }]
    const source = make()
    if (change === 'shorter ending') {
      events(source)[1].duration = createDuration('eighth')
      events(source).splice(2, 0, createRest({ id: 'fill', position: createTimePosition(1.5 * T), duration: createDuration('eighth') }))
    }
    if (change === 'rest at ending') events(source)[1] = createRest({ id: 'n1', position: createTimePosition(T) })
    if (change === 'partially selected second line') {
      score.octaveShifts.push({ id: 'second-line', type: '15mb', startEventId: 'n1', endEventId: 'n2' })
    }
    const original = structuredClone(score)
    const copy = buildRangeClipboard(source, createRangeSelection(source, 'n0', change === 'shorter ending' ? 'fill' : 'n1')!)!
    let id = 0
    const result = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, copy, () => `blocked-${++id}`)
    expect(result).toEqual({ blockedByOctaveEndpoint: true })
    expect(score).toEqual(original)
  }
)

it('keeps a single-note octave shift on its replacement through MusicXML', () => {
  const score = make()
  score.octaveShifts = [{ id: 'single-octave', type: '15mb', startEventId: 'n2', endEventId: 'n2' }]
  const clipboard = buildRangeClipboard(score, { type: 'event', eventId: 'n0' })!
  const result = buildRangePasteResult(score, { type: 'event', eventId: 'n2' }, clipboard, () => 'new-note')
  expect(result.command).toBeDefined()
  const pasted = applyScoreCommand(score, result.command!)
  expect(pasted.score.octaveShifts).toEqual([{ id: 'single-octave', type: '15mb', startEventId: 'new-note', endEventId: 'new-note' }])
  const reopened = parseMusicXml(serializeMusicXml(pasted.score))
  expect(reopened.octaveShifts).toHaveLength(1)
  expect(reopened.octaveShifts![0].startEventId).toBe(reopened.octaveShifts![0].endEventId)
  expect(serializeMidi(reopened)).toEqual(serializeMidi(pasted.score))
  const sameRange = { type: 'event' as const, eventId: 'new-note' }
  const sameClipboard = buildRangeClipboard(pasted.score, sameRange)!
  const samePaste = buildRangePasteCommand(pasted.score, sameRange, sameClipboard, () => 'same-position')
  expect(samePaste).toBeDefined()
  const repeated = applyScoreCommand(pasted.score, samePaste!)
  expect(repeated.score.octaveShifts).toEqual([
    { id: 'single-octave', type: '15mb', startEventId: 'same-position', endEventId: 'same-position' }
  ])
  expect(serializeMidi(repeated.score)).toEqual(serializeMidi(pasted.score))
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(score)
})

it('keeps the octave interval when the first beat is subdivided without changing the octave boundaries', () => {
  const score = make()
  const measure = score.parts[0].staves[0].measures[0]
  measure.voices.push(createVoice({ id: 'peer', events: [0, 1, 2, 3].map(index =>
    createNote({ id: `neighbor-${index}`, position: createTimePosition(index * T), pitch: { step: 'D', octave: 4 } })) }))
  score.octaveShifts = [{ id: 'from-two', type: '8va', startEventId: 'n2', endEventId: 'n3' }]
  const source = make()
  events(source)[0].duration = createDuration('eighth')
  events(source).splice(1, 0, createNote({
    id: 'subdivision', position: createTimePosition(T / 2), duration: createDuration('eighth'), pitch: { step: 'E', octave: 4 }
  }))
  const clipboard = buildRangeClipboard(source, createRangeSelection(source, 'n0', 'n1')!)!
  let id = 0
  const command = buildRangePasteCommand(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `subdivision-${++id}`)
  expect(command).toBeDefined()
  const result = applyScoreCommand(score, command!)
  expect(result.score.octaveShifts).toEqual([
    { id: 'from-two', type: '8va', startEventId: 'subdivision-1', endEventId: 'subdivision-3' }
  ])
  const peerEvents = (input: typeof score) => createPlaybackTimeline(input).events.filter(event => event.voiceId === 'peer')
  expect(peerEvents(result.score)).toEqual(peerEvents(score))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
})

it('keeps two fully matched overlapping octave shifts and their combined sounding range', () => {
  const score = make()
  score.octaveShifts = [
    { id: 'upper', type: '8va', startEventId: 'n2', endEventId: 'n3' },
    { id: 'lower', type: '8vb', startEventId: 'n3', endEventId: 'n3' }
  ]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  let id = 0
  const command = buildRangePasteCommand(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, () => `nested-${++id}`)
  expect(command).toBeDefined()
  const result = applyScoreCommand(score, command!)
  expect(result.score.octaveShifts).toEqual([
    { ...score.octaveShifts[0], startEventId: 'nested-1', endEventId: 'nested-2' },
    { ...score.octaveShifts[1], startEventId: 'nested-2', endEventId: 'nested-2' }
  ])
  const notes = createPlaybackTimeline(result.score).events.filter(event => event.eventId.startsWith('nested-'))
  expect(notes.map(event => Math.round(69 + 12 * Math.log2(event.frequency! / 440)))).toEqual([72, 62])
  const reopened = parseMusicXml(serializeMusicXml(result.score))
  expect(reopened.octaveShifts?.map(span => span.type).sort()).toEqual(['8va', '8vb'])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(result.score))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
})

it('copies an octave line to a new range and reuses it on repeated paste', () => {
  const score = make()
  const source = { id: 'source-octave', type: '8va' as const, startEventId: 'n0', endEventId: 'n1' }
  score.octaveShifts = [source]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  expect(clipboard.octaveShifts).toEqual([source])
  let id = 0
  const nextId = () => `octave-${++id}`
  const paste = buildRangePasteCommand(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, nextId)!
  const applied = applyScoreCommand(score, paste)
  expect(applied.score.octaveShifts).toEqual([source,
    { id: 'octave-3', type: '8va', startEventId: 'octave-1', endEventId: 'octave-2' }
  ])
  const repeated = buildRangePasteCommand(applied.score, createRangeSelection(applied.score, 'octave-1', 'octave-2')!,
    clipboard, nextId)!
  const second = applyScoreCommand(applied.score, repeated)
  expect(second.score.octaveShifts).toEqual([source,
    { id: 'octave-3', type: '8va', startEventId: 'octave-4', endEventId: 'octave-5' }
  ])
  const notes = createPlaybackTimeline(second.score).events.map(event => Math.round(69 + 12 * Math.log2(event.frequency! / 440)))
  expect(notes).toEqual([72, 74, 72, 74])
  expect(serializeMidi(second.score)).toEqual(serializeMidi(applied.score))
  expect(applyScoreCommand(second.score, second.undo).score).toEqual(applied.score)
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
})

it('reuses a one-note octave line when its copied note is pasted back onto itself', () => {
  const score = make()
  score.octaveShifts = [{ id: 'one-note', type: '15mb', startEventId: 'n2', endEventId: 'n2' }]
  const selection = { type: 'event', eventId: 'n2' } as const
  const clipboard = buildRangeClipboard(score, selection)!
  expect(clipboard.octaveShifts).toEqual(score.octaveShifts)
  let id = 0
  const paste = buildRangePasteResult(score, selection, clipboard, () => `paste-${++id}`)
  expect(paste).toMatchObject({ addedOctaveShiftCount: 0, reusedOctaveShiftCount: 1 })
  const result = applyScoreCommand(score, paste.command!)
  expect(result.score.octaveShifts).toEqual([
    { id: 'one-note', type: '15mb', startEventId: 'paste-1', endEventId: 'paste-1' }
  ])
  expect(serializeMidi(result.score)).toEqual(serializeMidi(score))
  expect(serializeMidi(parseMusicXml(serializeMusicXml(result.score)))).toEqual(serializeMidi(score))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
})

it('moves a one-note octave line through cut, paste and MusicXML', () => {
  const score = make()
  score.octaveShifts = [{ id: 'one-note', type: '15ma', startEventId: 'n2', endEventId: 'n2' }]
  const selection = { type: 'event', eventId: 'n2' } as const
  const clipboard = buildRangeClipboard(score, selection)!
  const cut = applyScoreCommand(score, buildCutWithContainedNotation(score, selection, clipboard, {})!.command!)
  expect(events(cut.score)[2]).toEqual(createRest({ id: 'n2', position: createTimePosition(2 * T) }))
  expect(cut.score.octaveShifts).toBeUndefined()

  let id = 0
  const paste = buildRangePasteCommand(cut.score, { type: 'event', eventId: 'n3' }, clipboard, () => `move-${++id}`)!
  const moved = applyScoreCommand(cut.score, paste)
  expect(moved.score.octaveShifts).toEqual([
    { id: 'move-2', type: '15ma', startEventId: 'move-1', endEventId: 'move-1' }
  ])
  expect(createPlaybackTimeline(moved.score).events.find(event => event.eventId === 'move-1')?.frequency)
    .toBe(createPlaybackTimeline(score).events.find(event => event.eventId === 'n2')?.frequency)
  expect(serializeMidi(parseMusicXml(serializeMusicXml(moved.score)))).toEqual(serializeMidi(moved.score))
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(cut.score)
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
})

it('reuses each equivalent octave line at most once when the source contains two identical lines', () => {
  const score = make()
  const overlay = { type: '8va' as const, startEventId: 'n0', endEventId: 'n1' }
  score.octaveShifts = [
    { ...overlay, id: 'first' }, { ...overlay, id: 'second' },
    { ...overlay, id: 'existing', startEventId: 'n2', endEventId: 'n3' }
  ]
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'n0', 'n1')!)!
  let id = 0
  const nextId = () => `new-${++id}`
  const paste = buildRangePasteResult(score, createRangeSelection(score, 'n2', 'n3')!, clipboard, nextId)
  expect(paste).toMatchObject({ addedOctaveShiftCount: 1, reusedOctaveShiftCount: 1 })
  const first = applyScoreCommand(score, paste.command!)
  const repeat = buildRangePasteResult(first.score, createRangeSelection(first.score, 'new-1', 'new-2')!, clipboard, nextId)
  expect(repeat).toMatchObject({ addedOctaveShiftCount: 0, reusedOctaveShiftCount: 2 })
  const second = applyScoreCommand(first.score, repeat.command!)
  expect(second.score.octaveShifts?.map(span => span.id)).toEqual(['first', 'second', 'existing', 'new-3'])
  expect(serializeMidi(second.score)).toEqual(serializeMidi(first.score))
  expect(applyScoreCommand(second.score, second.undo).score).toEqual(first.score)
})

it.each(['crosses the boundary', 'entirely covered', 'entirely outside'] as const)(
  'checks an existing tie in another voice that %s when an octave line is pasted', condition => {
    const source = make()
    source.octaveShifts = [{ id: 'source', type: '8va', startEventId: 'n0', endEventId: 'n1' }]
    const clipboard = buildRangeClipboard(source, createRangeSelection(source, 'n0', 'n1')!)!
    const destination = make()
    const head = condition === 'crosses the boundary' ? 1 : condition === 'entirely covered' ? 2 : 0
    const measure = destination.parts[0].staves[0].measures[0]
    measure.voices.push(createVoice({ id: 'other-voice', events: [0, 1, 2, 3].map(index =>
      createNote({
        id: `neighbor-${index}`, position: createTimePosition(index * T), pitch: { step: 'F', octave: 4 },
        ...(index === head ? { ties: { start: true } } : index === head + 1 ? { ties: { stop: true } } : {})
      })) }))
    const original = structuredClone(destination)
    let id = 0
    const paste = buildRangePasteResult(destination, createRangeSelection(destination, 'n2', 'n3')!, clipboard, () => `new-${++id}`)
    if (condition === 'crosses the boundary') {
      expect(paste).toEqual({ pasteBlockedBy: 'octave-staff-tie' })
      expect(destination).toEqual(original)
      return
    }
    expect(paste.command).toBeDefined()
    const result = applyScoreCommand(destination, paste.command!)
    expect(result.score.parts[0].staves[0].measures[0].voices[1]).toEqual(measure.voices[1])
    const sustain = createPlaybackTimeline(result.score).events.find(event => event.eventId === `neighbor-${head}`)!
    expect(sustain.durationBeats).toBe(2)
    expect(Math.round(69 + 12 * Math.log2(sustain.frequency! / 440))).toBe(condition === 'entirely covered' ? 77 : 65)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(original)
  }
)

it.each(['hairpin', 'octave'] as const)('does not block an unrelated source %s during ordinary destination paste', kind => {
  const score = make()
  if (kind === 'hairpin') score.hairpins = [{ id: 'source-span', type: 'crescendo', startEventId: 'n0', endEventId: 'n1', engraving: { offsetY: 0 } }]
  else score.octaveShifts = [{ id: 'source-span', type: '8va', startEventId: 'n0', endEventId: 'n1' }]
  const original = createNativeProject(score), clipboard = buildRangeClipboard(score, { type: 'event', eventId: 'n0' })!, command = buildRangePasteCommand(score, { type: 'event', eventId: 'n2' }, clipboard, () => 'pasted')!
  expect(command).toBeDefined(); const result = applyScoreCommand(score, command)
  expect(result.score.hairpins).toEqual(score.hairpins); expect(result.score.octaveShifts).toEqual(score.octaveShifts)
  expect(events(result.score)[2]).toMatchObject({ id: 'pasted', pitch: { step: 'C', octave: 4 } })
  expect(() => createNativeProject(result.score)).not.toThrow()
  expect(createNativeProject(applyScoreCommand(result.score, result.undo).score)).toEqual(original)
})
